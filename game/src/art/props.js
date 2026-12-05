// Груз юрты, ящик-препятствие и финишная арка. Каждая функция рисует в локальных координатах
// вокруг центра (x, y) с поворотом angle (радианы) и масштабом scale (1 = размер для машины scale 1).
import { PAL, hash2, rgba, flicker, FONT, ctxScale, CanvasCache, bakeSprite, drawSprite, drawGlow } from './core.js';
import { drawOrnament, drawOrnamentBand } from './ornament.js';

// Размеры груза при scale = 1 (ширина, высота) в пикселях; удобно для физических тел
export const CARGO_SIZE = {
  felt: { w: 58, h: 20 },
  kerege: { w: 62, h: 26 },
  shanyrak: { w: 38, h: 38 },
  canister: { w: 22, h: 28 },
};

function feltRoll(ctx, w, h) {
  const r = h / 2;
  // тело рулона
  ctx.beginPath();
  ctx.moveTo(-w / 2 + r * 0.5, -r);
  ctx.lineTo(w / 2 - r * 0.5, -r);
  ctx.ellipse(w / 2 - r * 0.5, 0, r * 0.5, r, 0, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-w / 2 + r * 0.5, r);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#e2cba5');
  g.addColorStop(0.5, PAL.felt);
  g.addColorStop(1, PAL.feltDark);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.2; ctx.stroke();
  // красная полоса с орнаментом
  ctx.save();
  ctx.clip();
  ctx.fillStyle = PAL.feltRed;
  ctx.fillRect(-w * 0.22, -r, w * 0.44, h);
  drawOrnamentBand(ctx, -w * 0.21, 1, w * 0.21, h * 0.62, '#e9cf9f', 1.1);
  ctx.restore();
  // торец со спиралью
  ctx.fillStyle = '#b59a76';
  ctx.beginPath(); ctx.ellipse(-w / 2 + r * 0.5, 0, r * 0.5, r, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#6d543d'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= 30; i++) {
    const th = i * 0.55, rr = (i / 30) * 0.95;
    ctx.lineTo(-w / 2 + r * 0.5 + Math.cos(th) * r * 0.5 * rr, Math.sin(th) * r * rr);
  }
  ctx.stroke();
  // верёвки
  ctx.strokeStyle = '#3b2a20'; ctx.lineWidth = 2;
  for (const k of [-0.32, 0.32]) { ctx.beginPath(); ctx.moveTo(w * k, -r); ctx.lineTo(w * k, r); ctx.stroke(); }
}

function kerege(ctx, w, h) {
  // сложенная решётка: ромбическая сетка из реек
  ctx.save();
  ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
  ctx.fillStyle = 'rgba(30,14,18,0.55)';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  const step = 9;
  for (const pass of [[PAL.woodDark, 3.2], [PAL.wood, 1.8]]) {
    ctx.strokeStyle = pass[0]; ctx.lineWidth = pass[1];
    ctx.beginPath();
    for (let x = -w / 2 - h; x < w / 2 + h; x += step) {
      ctx.moveTo(x, -h / 2); ctx.lineTo(x + h, h / 2);
      ctx.moveTo(x + h, -h / 2); ctx.lineTo(x, h / 2);
    }
    ctx.stroke();
  }
  // узлы-заклёпки
  ctx.fillStyle = '#e0c28c';
  for (let x = -w / 2 - h; x < w / 2 + h; x += step) {
    for (let k = 0; k <= 1; k += 0.5) {
      const px = x + h * k + (k === 0.5 ? 0 : 0), py = -h / 2 + h * k;
      if (px > -w / 2 && px < w / 2) { ctx.beginPath(); ctx.arc(px + step / 2 * (k === 0.5 ? 1 : 0), py, 1, 0, 7); ctx.fill(); }
    }
  }
  ctx.restore();
  // стяжки
  ctx.strokeStyle = '#3b2a20'; ctx.lineWidth = 2.4;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = PAL.feltRed; ctx.lineWidth = 3;
  for (const k of [-0.3, 0.3]) { ctx.beginPath(); ctx.moveTo(w * k, -h / 2 - 1); ctx.lineTo(w * k, h / 2 + 1); ctx.stroke(); }
}

function shanyrak(ctx, d) {
  const r = d / 2;
  // обод
  ctx.strokeStyle = PAL.woodDark; ctx.lineWidth = r * 0.3;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = PAL.wood; ctx.lineWidth = r * 0.17;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke();
  // перекрестье: по три гнутые дуги в каждую сторону
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.clip();
  ctx.strokeStyle = PAL.wood; ctx.lineWidth = r * 0.1; ctx.lineCap = 'round';
  for (const dir of [0, Math.PI / 2]) {
    ctx.save(); ctx.rotate(dir);
    for (const o of [-0.32, 0, 0.32]) {
      ctx.beginPath();
      ctx.moveTo(o * r, -r);
      ctx.quadraticCurveTo(o * r * 1.6, 0, o * r, r);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
  // орнамент на ободе
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.save(); ctx.translate(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85); ctx.rotate(a + Math.PI / 2);
    drawOrnament(ctx, 0, 0, r * 0.32, PAL.feltRed, 1);
    ctx.restore();
  }
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
}

function canister(ctx, w, h) {
  // ручка
  ctx.strokeStyle = '#1c2a2c'; ctx.lineWidth = 3;
  ctx.strokeRect(-w * 0.32, -h / 2 - 5, w * 0.4, 6);
  ctx.fillStyle = '#1c2a2c';
  ctx.fillRect(w * 0.18, -h / 2 - 5, 5, 6);
  // корпус
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  g.addColorStop(0, '#24383b');
  g.addColorStop(0.4, '#3b5a5d');
  g.addColorStop(1, '#1a2729');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(-w / 2, -h / 2, w, h, 3) : ctx.rect(-w / 2, -h / 2, w, h);
  ctx.fill();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.2; ctx.stroke();
  // X-тиснение
  ctx.strokeStyle = 'rgba(160,220,220,0.25)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-w * 0.35, -h * 0.35); ctx.lineTo(w * 0.35, h * 0.35);
  ctx.moveTo(w * 0.35, -h * 0.35); ctx.lineTo(-w * 0.35, h * 0.35);
  ctx.stroke();
  // светящаяся полоса-метка
  ctx.save();
  ctx.fillStyle = PAL.neon; ctx.shadowColor = PAL.neon; ctx.shadowBlur = 6;
  ctx.fillRect(-w / 2 + 2, h * 0.12, w - 4, 2);
  ctx.restore();
}

function paintCargo(g, kind, lost) {
  const S = CARGO_SIZE[kind] ?? CARGO_SIZE.felt;
  if (kind === 'kerege') kerege(g, S.w, S.h);
  else if (kind === 'shanyrak') shanyrak(g, S.w);
  else if (kind === 'canister') canister(g, S.w, S.h);
  else feltRoll(g, S.w, S.h);
  if (lost) {
    // потерянный груз: притушен и холоднее (тонировка только по силуэту)
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(24,10,26,0.5)';
    g.fillRect(-S.w, -S.h, S.w * 2, S.h * 2);
    g.globalCompositeOperation = 'source-over';
  }
}

const cargoCache = new CanvasCache(24);

// Подгонка под физические тела груза из config.js (1 м = 42 единицы корпуса, как у CAR_GEOM):
// sx, sy растягивают рисунок до размера тела, lift поднимает рисунок над центром тела,
// чтобы низ совпал с низом тела (рисунок выше физической коробки).
export const CARGO_FIT = {
  kerege: { sx: 0.81, sy: 0.42, lift: 3 },     // 1.2 x 0.12 м
  felt: { sx: 0.6, sy: 0.85, lift: 0 },        // круг r 0.2 м
  shanyrak: { sx: 0.66, sy: 0.66, lift: 0 },   // круг r 0.3 м
  canister: { sx: 0.62, sy: 0.55, lift: 0.5 }, // 0.34 x 0.34 м
};

// fit: true рисует груз в размер физического тела (scale = px на единицу корпуса)
export function drawCargo(ctx, kind, { x, y, angle = 0, scale = 1, lost = false, fit = false }, t = 0) {
  const S = CARGO_SIZE[kind] ?? CARGO_SIZE.felt;
  const F = fit ? (CARGO_FIT[kind] ?? CARGO_FIT.felt) : null;
  const sxk = F ? F.sx : 1, syk = F ? F.sy : 1;
  const k = Math.round(scale * Math.max(sxk, syk) * ctxScale(ctx) * 1.5 * 20) / 20;
  const pad = 8;
  const sp = cargoCache.get(`${kind}:${lost ? 1 : 0}@${k}`, () =>
    bakeSprite([-S.w / 2 - pad, -S.h / 2 - pad, S.w / 2 + pad, S.h / 2 + pad], k, (g) => paintCargo(g, kind, lost)));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (F && F.lift) ctx.translate(0, -F.lift * scale);
  ctx.scale(scale * sxk, scale * syk);
  drawSprite(ctx, sp);
  if (lost) drawGlow(ctx, 0, S.h / 2, S.w * 0.7, PAL.crimson, 0.35 + 0.2 * Math.sin(t * 6));
  ctx.restore();
}

// Ящик-препятствие. x, y = центр, w, h в пикселях экрана.
export function drawCrate(ctx, { x, y, w = 40, h = 40, angle = 0, broken = false }, t = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const box = (bw, bh) => {
    ctx.fillStyle = '#5a3a26';
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    // доски
    ctx.strokeStyle = 'rgba(20,8,6,0.55)'; ctx.lineWidth = 1;
    const planks = Math.max(2, Math.round(bh / 10));
    for (let i = 1; i < planks; i++) { const py = -bh / 2 + (bh * i) / planks; ctx.beginPath(); ctx.moveTo(-bw / 2, py); ctx.lineTo(bw / 2, py); ctx.stroke(); }
    // рамка и раскос
    ctx.strokeStyle = '#2b1a12'; ctx.lineWidth = Math.max(2, bw * 0.09);
    ctx.strokeRect(-bw / 2 + ctx.lineWidth / 2, -bh / 2 + ctx.lineWidth / 2, bw - ctx.lineWidth, bh - ctx.lineWidth);
    ctx.beginPath(); ctx.moveTo(-bw / 2, bh / 2); ctx.lineTo(bw / 2, -bh / 2); ctx.stroke();
    // трафарет
    ctx.fillStyle = 'rgba(255,179,71,0.55)';
    ctx.font = `700 ${Math.round(bh * 0.22)}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ЖҮК', -bw * 0.12, bh * 0.18);
  };
  if (!broken) {
    box(w, h);
  } else {
    // две половины разошлись, щепки
    ctx.save(); ctx.translate(-w * 0.18, h * 0.08); ctx.rotate(-0.35);
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w * 0.55, h); ctx.clip(); box(w, h); ctx.restore();
    ctx.save(); ctx.translate(w * 0.2, h * 0.12); ctx.rotate(0.42);
    ctx.beginPath(); ctx.rect(w * 0.05, -h / 2, w * 0.45, h); ctx.clip(); box(w, h); ctx.restore();
    ctx.fillStyle = '#7a5236';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate((hash2(i, 501) - 0.5) * w * 1.4, h * 0.35 + hash2(i, 502) * h * 0.2);
      ctx.rotate(hash2(i, 503) * 3);
      ctx.fillRect(-w * 0.12, -1.2, w * 0.24, 2.4);
      ctx.restore();
    }
  }
  ctx.restore();
}

// Финишная арка: два столба, перекладина с орнаментом, неоновая надпись «МӘРЕ», ленты.
// x = центр арки, groundY = уровень земли под ней (пиксели экрана).
export function drawFinishArch(ctx, x, groundY, scale = 1, t = 0) {
  const s = scale;
  const H = 190 * s, W = 170 * s;
  ctx.save();
  ctx.translate(x, groundY);
  // свечение у основания
  const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.8);
  gl.addColorStop(0, 'rgba(45,226,230,0.22)');
  gl.addColorStop(1, 'rgba(45,226,230,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(-W, -H * 0.4, W * 2, H * 0.5);
  // столбы-фермы
  for (const sx of [-W / 2, W / 2]) {
    ctx.fillStyle = '#1f161d';
    ctx.fillRect(sx - 6 * s, -H, 12 * s, H);
    ctx.strokeStyle = '#4a3c44'; ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    for (let y = 0; y > -H; y -= 14 * s) { ctx.moveTo(sx - 6 * s, y); ctx.lineTo(sx + 6 * s, y - 14 * s); }
    ctx.stroke();
    // орнамент на столбе
    drawOrnament(ctx, sx, -H * 0.62, 16 * s, rgba(PAL.bronze, 0.8), 1.2 * s);
  }
  // ленты-тумары под перекладиной: по три с каждого края, треплются ветром
  const cols = [PAL.crimson, '#e9cf9f', PAL.feltRed];
  for (const side of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const rx = side * (W / 2 - 14 * s - j * 9 * s);
      const len = (34 + j * 8) * s;
      ctx.strokeStyle = cols[j]; ctx.lineWidth = 3 * s; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx, -H + 4 * s);
      for (let i = 1; i <= 5; i++) {
        const u = i / 5;
        ctx.lineTo(rx - u * 8 * s + Math.sin(t * 5 + i * 0.9 + j + side) * 3 * u * s, -H + 4 * s + u * len);
      }
      ctx.stroke();
    }
  }
  // перекладина
  ctx.fillStyle = '#2a1d26';
  ctx.fillRect(-W / 2 - 16 * s, -H - 30 * s, W + 32 * s, 34 * s);
  ctx.strokeStyle = PAL.bronze; ctx.lineWidth = 1.5 * s;
  ctx.strokeRect(-W / 2 - 14 * s, -H - 28 * s, W + 28 * s, 30 * s);
  drawOrnament(ctx, -W / 2 - 2 * s, -H - 13 * s, 20 * s, PAL.bronze, 1.6 * s);
  drawOrnament(ctx, W / 2 + 2 * s, -H - 13 * s, 20 * s, PAL.bronze, 1.6 * s);
  // неоновая надпись
  const f = flicker(t, 777);
  ctx.save();
  ctx.globalAlpha = f;
  ctx.font = `800 ${Math.round(24 * s)}px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  drawGlow(ctx, 0, -H - 12 * s, 70 * s, PAL.neon, 0.35);
  ctx.strokeStyle = rgba(PAL.neon, 0.5); ctx.lineWidth = 4 * s; ctx.lineJoin = 'round';
  ctx.strokeText('МӘРЕ', 0, -H - 12 * s);
  ctx.fillStyle = '#e8ffff';
  ctx.fillText('МӘРЕ', 0, -H - 12 * s);
  ctx.restore();
  // шахматная полоса на земле
  ctx.globalAlpha = 0.85;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#e8ffff' : '#140c12';
    ctx.fillRect(-W / 2 + (W / 8) * i, -3 * s, W / 8, 3 * s);
  }
  ctx.restore();
}

// Остов машины-препятствие: низкий ржавый корпус без колёс, пустые арки, торчащая рама.
// x, y = середина основания на земле, w, h в пикселях экрана, angle = наклон склона.
export function drawWreck(ctx, { x, y, w = 100, h = 20, angle = 0 }, t = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(-w / 2, 2);
  ctx.lineTo(-w / 2, -h * 0.55);
  ctx.lineTo(-w * 0.22, -h);
  ctx.lineTo(w * 0.25, -h);
  ctx.lineTo(w / 2, -h * 0.4);
  ctx.lineTo(w / 2, 2);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -h, 0, 0);
  g.addColorStop(0, PAL.rust);
  g.addColorStop(1, PAL.rustDark);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = hash2(i, 611) < 0.5 ? 'rgba(20,8,8,0.4)' : 'rgba(200,110,60,0.18)';
    ctx.beginPath();
    ctx.ellipse((hash2(i, 612) - 0.5) * w, -hash2(i, 613) * h, 1 + hash2(i, 614) * w * 0.04, 1 + hash2(i, 615) * h * 0.1, 0, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  // пустые арки
  ctx.fillStyle = '#0c0710';
  for (const ax of [-0.28, 0.28]) { ctx.beginPath(); ctx.arc(ax * w, 2, h * 0.42, Math.PI, 0); ctx.fill(); }
  // окно и торчащая рама
  ctx.fillStyle = 'rgba(45,226,230,0.12)';
  ctx.fillRect(-w * 0.15, -h * 0.9, w * 0.3, h * 0.3);
  ctx.strokeStyle = '#4a3c44'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w * 0.1, -h); ctx.lineTo(w * 0.3, -h * 1.6); ctx.moveTo(-w * 0.3, -h * 0.8); ctx.lineTo(-w * 0.42, -h * 1.3); ctx.stroke();
  // тлеющий огонёк в кабине
  drawGlow(ctx, 0, -h * 0.75, h * 0.9, PAL.crimson, 0.25 + 0.1 * Math.sin(t * 3));
  ctx.restore();
}
