// Кочевые декорации для фоновых слоёв: юрта, конь, верблюд, балбал, курган, ворота-арка, ковры на верёвке,
// коновязь, мазар, лодка, ржавый корабль, тополь, тарелка, шест с флагом, кострище.
// Статичное рисуется силуэтом цвета слоя с приглушёнными акцентами и уходит в кэш кусков (world.js).
// Живое (дым из шаңырақ, огонь, флаги) рисуется каждый кадр функциями drawSmoke / drawFire / drawFlag.
import { PAL, hash2, mix, rgba, makeCanvas, drawGlow } from './core.js';
import { drawOrnament } from './ornament.js';

// Тон слоя: col силуэт, felt войлок, fade доля смешивания акцентов с силуэтом (дымка), det детализация 0..2
export function makeTone(col, feltK, fade, det) {
  const memo = new Map();
  return {
    col, fade, det,
    felt: mix(col, PAL.felt, feltK),
    feltDark: mix(col, PAL.feltDark, feltK * 0.8),
    stone: mix(col, '#8c7a82', feltK * 0.9),
    acc(c) { let v = memo.get(c); if (!v) { v = mix(c, col, fade); memo.set(c, v); } return v; },
  };
}

// Габариты юрты от ширины: стена, полная высота, шаңырақ, тарелка
export function yurtDims(w, x = 0, base = 0) {
  const hw = w * 0.26, H = w * 0.56, sw = w * 0.2;
  return { hw, H, sw, top: base - H, wt: base - hw, smokeX: x, smokeY: base - H - w * 0.03, dishX: x + w * 0.34, dishY: base - hw - w * 0.13 };
}

// Юрта: x центр, base земля, w ширина в px. o: { seed, orn, patch, neon, dish, door (сдвиг двери, доля w) }
export function drawYurt(g, x, base, w, T, o = {}) {
  const { hw, H, sw, top, wt } = yurtDims(w, x, base);
  const L = x - w / 2, R = x + w / 2;
  const seed = o.seed || 0;
  const dX = x + (o.door || 0) * w, dw = w * 0.15, dh = hw * 0.84;
  const lit = 1 - T.fade * 0.45;
  const body = () => {
    g.beginPath();
    g.moveTo(L + w * 0.015, base);
    g.lineTo(L, wt);
    g.bezierCurveTo(L + w * 0.05, wt - w * 0.16, x - sw * 1.3, top + w * 0.035, x - sw / 2, top);
    g.lineTo(x + sw / 2, top);
    g.bezierCurveTo(x + sw * 1.3, top + w * 0.035, R - w * 0.05, wt - w * 0.16, R, wt);
    g.lineTo(R - w * 0.015, base);
    g.closePath();
  };
  // тёплый отсвет двери на земле
  if (T.det > 0) {
    const gl = g.createRadialGradient(dX, base, 0, dX, base, w * 0.5);
    gl.addColorStop(0, `rgba(255,160,70,${(0.3 * lit).toFixed(3)})`);
    gl.addColorStop(1, 'rgba(255,160,70,0)');
    g.fillStyle = gl;
    g.fillRect(dX - w * 0.5, base - w * 0.2, w, w * 0.3);
  }
  body();
  g.fillStyle = T.felt;
  g.fill();
  g.save();
  body();
  g.clip();
  // закат справа, тень слева
  const sh = g.createLinearGradient(L, 0, R, 0);
  sh.addColorStop(0, 'rgba(8,3,10,0.42)');
  sh.addColorStop(0.55, 'rgba(8,3,10,0.06)');
  sh.addColorStop(1, 'rgba(255,170,120,0.12)');
  g.fillStyle = sh;
  g.fillRect(L, top, w, H);
  g.fillStyle = 'rgba(8,3,10,0.2)';
  g.fillRect(L, wt, w, hw);
  if (T.det >= 1) {
    // уықтар: швы войлока от шаңырақ к стене
    g.strokeStyle = 'rgba(8,3,10,0.24)';
    g.lineWidth = Math.max(0.6, w * 0.008);
    g.beginPath();
    for (let k = 1; k < 9; k++) { const u = k / 9; g.moveTo(x - sw / 2 + sw * u, top); g.lineTo(L + w * u, wt); }
    g.stroke();
    // пояс-белдеу на стыке купола и стены
    g.fillStyle = T.acc(PAL.feltRed);
    g.fillRect(L, wt - w * 0.014, w, w * 0.045);
    // войлочная полоса с қошқар мүйіз по стене
    if (o.orn) {
      const by = wt + hw * 0.16, bh = hw * 0.5;
      g.fillStyle = T.acc('#5a1828');
      g.fillRect(L, by, w, bh);
      const os = bh * 0.8, step = os * 1.15, oc = T.acc(PAL.amber);
      for (let ox = L + step * 0.55; ox < R - step * 0.3; ox += step) {
        if (Math.abs(ox - dX) < dw * 0.9) continue;
        drawOrnament(g, ox, by + bh * 0.48, os, oc, Math.max(0.6, os * 0.085));
      }
    }
  }
  if (o.patch) {
    // заплаты из листового железа, шина прижимает войлок
    const n = 2 + Math.floor(hash2(seed, 3) * 2);
    for (let k = 0; k < n; k++) {
      const px = L + w * (0.12 + hash2(seed, 10 + k) * 0.62), py = top + H * (0.2 + hash2(seed, 20 + k) * 0.55);
      const pw = w * (0.1 + hash2(seed, 30 + k) * 0.1), ph = w * (0.06 + hash2(seed, 40 + k) * 0.06);
      g.save();
      g.translate(px, py);
      g.rotate((hash2(seed, 50 + k) - 0.5) * 0.4);
      g.fillStyle = T.acc(k % 2 ? PAL.rust : PAL.steel);
      g.fillRect(-pw / 2, -ph / 2, pw, ph);
      g.fillStyle = 'rgba(255,190,150,0.18)';
      g.fillRect(-pw / 2, -ph / 2, pw, Math.max(0.6, ph * 0.12));
      if (T.det >= 1) {
        g.fillStyle = 'rgba(8,3,10,0.5)';
        for (const [rx, ry] of [[-0.4, -0.35], [0.4, -0.35], [-0.4, 0.35], [0.4, 0.35]]) g.fillRect(rx * pw - 0.5, ry * ph - 0.5, 1, 1);
      }
      g.restore();
    }
    g.strokeStyle = 'rgba(8,3,10,0.7)';
    g.lineWidth = Math.max(1, w * 0.022);
    g.beginPath();
    g.ellipse(x - w * 0.2, top + w * 0.1, w * 0.065, w * 0.026, -0.42, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // шаңырақ: приподнятый венец с перекрестьем
  g.fillStyle = T.feltDark;
  g.beginPath();
  g.ellipse(x, top + 0.5, sw * 0.56, w * 0.035, 0, Math.PI, 0);
  g.fill();
  if (T.det >= 1) {
    g.strokeStyle = T.acc(PAL.wood);
    g.lineWidth = Math.max(0.7, w * 0.012);
    g.beginPath();
    g.ellipse(x, top + 0.5, sw * 0.56, w * 0.035, 0, Math.PI, 0);
    g.moveTo(x - sw * 0.4, top);
    g.quadraticCurveTo(x, top - w * 0.07, x + sw * 0.4, top);
    g.moveTo(x - sw * 0.2, top);
    g.quadraticCurveTo(x, top - w * 0.05, x + sw * 0.2, top);
    g.stroke();
    // откинутый түндік: войлочный клапан на куполе
    g.fillStyle = T.feltDark;
    g.beginPath();
    g.moveTo(x - sw * 0.5, top + 1);
    g.lineTo(x - sw * 1.2, top + w * 0.07);
    g.lineTo(x - sw * 0.9, top + w * 0.1);
    g.lineTo(x - sw * 0.2, top + w * 0.03);
    g.closePath();
    g.fill();
  }

  // дверь: резная рама и тёплый свет изнутри
  if (T.det >= 1) {
    g.fillStyle = T.acc(PAL.woodDark);
    g.fillRect(dX - dw / 2 - w * 0.02, base - dh - w * 0.025, dw + w * 0.04, dh + w * 0.025);
  }
  const dg = g.createLinearGradient(0, base - dh, 0, base);
  dg.addColorStop(0, `rgba(255,190,90,${(0.95 * lit).toFixed(3)})`);
  dg.addColorStop(1, `rgba(255,110,60,${(0.75 * lit).toFixed(3)})`);
  g.fillStyle = dg;
  g.fillRect(dX - dw / 2, base - dh, dw, dh);
  if (T.det >= 2) {
    // свёрнутый войлочный полог над дверью и силуэт человека в проёме у части юрт
    g.fillStyle = T.feltDark;
    g.fillRect(dX - dw * 0.65, base - dh - w * 0.04, dw * 1.3, w * 0.035);
    if (hash2(seed, 7) < 0.35) {
      g.fillStyle = 'rgba(20,8,16,0.85)';
      g.beginPath();
      g.arc(dX + dw * 0.1, base - dh * 0.78, dw * 0.13, 0, Math.PI * 2);
      g.fillRect(dX + dw * 0.1 - dw * 0.18, base - dh * 0.66, dw * 0.36, dh * 0.66);
      g.fill();
    }
    drawOrnament(g, dX, base - dh - w * 0.075, w * 0.06, T.acc(PAL.amber), Math.max(0.6, w * 0.006));
  }

  // контровой свет заката по правому скату
  g.strokeStyle = `rgba(255,170,120,${(0.55 * lit).toFixed(3)})`;
  g.lineWidth = Math.max(1, w * 0.016);
  g.beginPath();
  g.moveTo(x - sw / 2, top);
  g.lineTo(x + sw / 2, top);
  g.bezierCurveTo(x + sw * 1.3, top + w * 0.035, R - w * 0.05, wt - w * 0.16, R, wt);
  g.stroke();

  // неоновая полоса по поясу (кибер-юрта)
  if (o.neon) {
    const a = 1 - T.fade * 0.5;
    g.strokeStyle = rgba(PAL.neon, 0.22 * a);
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(L + 1, wt + w * 0.01); g.lineTo(R - 1, wt + w * 0.01); g.stroke();
    g.strokeStyle = `rgba(170,250,250,${(0.9 * a).toFixed(3)})`;
    g.lineWidth = 1.2;
    g.stroke();
    g.beginPath();
    g.moveTo(dX - dw / 2 - 1.5, base); g.lineTo(dX - dw / 2 - 1.5, base - dh - 1.5); g.lineTo(dX + dw / 2 + 1.5, base - dh - 1.5); g.lineTo(dX + dw / 2 + 1.5, base);
    g.stroke();
  }
  // провод от шаңырақ к столбу рядом
  if (o.patch && T.det >= 1) {
    const px = R + w * 0.1, ph = H * 1.15;
    g.strokeStyle = T.col;
    g.lineWidth = Math.max(1, w * 0.02);
    g.beginPath(); g.moveTo(px, base); g.lineTo(px, base - ph); g.moveTo(px - w * 0.05, base - ph + 2); g.lineTo(px + w * 0.05, base - ph + 2); g.stroke();
    g.strokeStyle = 'rgba(8,3,10,0.75)';
    g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(x + sw * 0.3, top); g.quadraticCurveTo((x + px) / 2, top + H * 0.35, px, base - ph + 2); g.stroke();
  }
  if (o.dish) {
    const d = yurtDims(w, x, base);
    drawDish(g, d.dishX, d.dishY, w * 0.13, T);
  }
}

// Спутниковая тарелка на кронштейне, чаша смотрит вверх-вправо
export function drawDish(g, cx, cy, r, T) {
  g.save();
  g.strokeStyle = T.col;
  g.lineWidth = Math.max(1, r * 0.12);
  g.beginPath(); g.moveTo(cx - r * 0.2, cy + r * 0.9); g.lineTo(cx, cy); g.stroke();
  g.translate(cx, cy);
  g.rotate(-0.55);
  g.fillStyle = T.acc('#8d8896');
  g.beginPath(); g.ellipse(0, 0, r, r * 0.4, 0, 0, Math.PI); g.fill();
  g.strokeStyle = 'rgba(255,180,140,0.45)';
  g.lineWidth = 1;
  g.beginPath(); g.ellipse(0, 0, r, r * 0.4, 0, Math.PI, Math.PI * 2); g.stroke();
  g.strokeStyle = T.col;
  g.beginPath(); g.moveTo(-r * 0.6, 0); g.lineTo(0, -r * 0.85); g.lineTo(r * 0.6, 0); g.stroke();
  g.restore();
}

// Конь: h высота в холке, dir 1 мордой вправо, graze пасётся (голова вниз), saddle цвет попоны
export function drawHorse(g, x, base, h, col, dir = 1, graze = false, saddle = null) {
  g.save();
  g.translate(x, base);
  g.scale(dir * h, h);
  g.fillStyle = col;
  g.strokeStyle = col;
  g.lineCap = 'round';
  g.beginPath(); g.ellipse(0, -0.8, 0.52, 0.2, 0, 0, Math.PI * 2); g.fill();
  g.beginPath();
  if (!graze) {
    g.moveTo(0.28, -0.92); g.lineTo(0.52, -1.3); g.lineTo(0.6, -1.42); g.lineTo(0.66, -1.38);
    g.lineTo(0.92, -1.12); g.lineTo(0.86, -1.04); g.lineTo(0.66, -1.16); g.lineTo(0.52, -0.68);
  } else {
    g.moveTo(0.3, -0.94); g.lineTo(0.64, -0.74); g.lineTo(0.86, -0.22); g.lineTo(0.76, -0.15); g.lineTo(0.58, -0.5); g.lineTo(0.42, -0.64);
  }
  g.closePath();
  g.fill();
  g.lineWidth = 0.075;
  g.beginPath();
  for (const [lx, dx] of [[-0.42, -0.05], [-0.3, 0.06], [0.3, 0.03], [0.42, -0.04]]) { g.moveTo(lx, -0.72); g.lineTo(lx + dx, 0); }
  g.stroke();
  g.lineWidth = 0.09;
  g.beginPath(); g.moveTo(-0.5, -0.88); g.quadraticCurveTo(-0.7, -0.7, -0.64, -0.36); g.stroke();
  if (saddle) {
    g.fillStyle = saddle;
    g.fillRect(-0.16, -1.0, 0.34, 0.2);
  }
  g.restore();
}

// Двугорбый верблюд: h высота в плечах, pack вьюк между горбами
export function drawCamel(g, x, base, h, col, dir = 1, pack = null) {
  g.save();
  g.translate(x, base);
  g.scale(dir * h, h);
  g.fillStyle = col;
  g.strokeStyle = col;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-0.56, -0.95);
  g.quadraticCurveTo(-0.46, -1.42, -0.24, -1.05);
  g.quadraticCurveTo(-0.06, -1.46, 0.12, -1.0);
  g.lineTo(0.36, -0.98);
  g.quadraticCurveTo(0.6, -0.98, 0.62, -1.3);
  g.lineTo(0.66, -1.5); g.lineTo(0.8, -1.5); g.lineTo(0.86, -1.42); g.lineTo(0.72, -1.37);
  g.quadraticCurveTo(0.74, -0.86, 0.36, -0.72);
  g.lineTo(-0.5, -0.7);
  g.closePath();
  g.fill();
  g.lineWidth = 0.08;
  g.beginPath();
  for (const [lx, dx] of [[-0.44, -0.04], [-0.32, 0.05], [0.18, 0.03], [0.3, -0.03]]) { g.moveTo(lx, -0.74); g.lineTo(lx + dx, 0); }
  g.moveTo(-0.55, -0.92); g.quadraticCurveTo(-0.64, -0.8, -0.6, -0.62);
  g.stroke();
  if (pack) {
    g.fillStyle = pack;
    g.fillRect(-0.28, -1.12, 0.3, 0.3);
    g.fillStyle = 'rgba(8,3,10,0.35)';
    g.fillRect(-0.28, -0.88, 0.3, 0.06);
  }
  g.restore();
}

// Коновязь: два столба, верёвка, 2-3 коня под сёдлами
export function drawHitch(g, x, base, w, T, seed) {
  const ph = w * 0.36, L = x - w / 2, R = x + w / 2;
  g.strokeStyle = T.col;
  g.lineWidth = Math.max(1.2, w * 0.03);
  g.beginPath();
  g.moveTo(L + w * 0.04, base); g.lineTo(L + w * 0.04, base - ph);
  g.moveTo(R - w * 0.04, base); g.lineTo(R - w * 0.04, base - ph);
  g.stroke();
  g.lineWidth = Math.max(0.8, w * 0.012);
  g.beginPath(); g.moveTo(L + w * 0.04, base - ph * 0.92); g.lineTo(R - w * 0.04, base - ph * 0.92); g.stroke();
  const n = 2 + (hash2(seed, 1) < 0.5 ? 1 : 0);
  const hh = w * 0.3;
  const saddles = [PAL.feltRed, '#1f6a6e', PAL.bronze];
  for (let k = 0; k < n; k++) {
    const hx = L + w * (0.22 + (k / (n - 1)) * 0.56);
    const dir = hash2(seed, 10 + k) < 0.6 ? 1 : -1;
    const graze = hash2(seed, 20 + k) < 0.35;
    drawHorse(g, hx, base, hh * (0.9 + hash2(seed, 30 + k) * 0.15), T.col, dir, graze, T.det >= 1 ? T.acc(saddles[(seed + k) % 3]) : null);
  }
}

// Балбал: каменное изваяние тюрка с чашей в руках
export function drawBalbal(g, x, base, h, T, seed) {
  g.save();
  g.translate(x, base);
  g.rotate((hash2(seed, 1) - 0.5) * 0.16);
  const w = h * 0.38;
  g.fillStyle = T.stone;
  g.beginPath();
  g.moveTo(-w * 0.5, 0);
  g.lineTo(-w * 0.56, -h * 0.55);
  g.lineTo(-w * 0.5, -h * 0.68);
  g.lineTo(-w * 0.3, -h * 0.72);
  g.bezierCurveTo(-w * 0.42, -h * 0.98, w * 0.42, -h * 0.98, w * 0.3, -h * 0.72);
  g.lineTo(w * 0.5, -h * 0.68);
  g.lineTo(w * 0.56, -h * 0.55);
  g.lineTo(w * 0.5, 0);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(8,3,10,0.3)';
  g.fillRect(-w * 0.56, -h * 0.7, w * 0.3, h * 0.7);
  if (T.det >= 1) {
    g.strokeStyle = 'rgba(8,3,10,0.5)';
    g.lineWidth = Math.max(0.6, h * 0.03);
    g.beginPath();
    g.moveTo(-w * 0.2, -h * 0.84); g.lineTo(-w * 0.06, -h * 0.84);
    g.moveTo(w * 0.06, -h * 0.84); g.lineTo(w * 0.2, -h * 0.84);
    g.moveTo(-w * 0.18, -h * 0.76); g.quadraticCurveTo(0, -h * 0.8, w * 0.18, -h * 0.76);
    g.moveTo(-w * 0.4, -h * 0.58); g.quadraticCurveTo(-w * 0.1, -h * 0.44, w * 0.05, -h * 0.47);
    g.moveTo(w * 0.4, -h * 0.58); g.quadraticCurveTo(w * 0.2, -h * 0.5, w * 0.08, -h * 0.47);
    g.stroke();
    g.fillStyle = 'rgba(8,3,10,0.45)';
    g.fillRect(-w * 0.02, -h * 0.52, w * 0.14, h * 0.1);
  }
  g.strokeStyle = 'rgba(255,170,120,0.4)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(w * 0.2, -h * 0.92); g.quadraticCurveTo(w * 0.42, -h * 0.85, w * 0.3, -h * 0.72); g.lineTo(w * 0.56, -h * 0.55); g.stroke();
  g.restore();
}

// Курган: пологий холм с камнями по гребню
export function drawKurgan(g, x, base, w, T, seed) {
  const h = w * 0.19;
  g.fillStyle = mix(T.col, PAL.soilLight, 0.18);
  g.beginPath(); g.ellipse(x, base + 1, w / 2, h, 0, Math.PI, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,170,120,0.28)';
  g.lineWidth = 1;
  g.beginPath(); g.ellipse(x, base + 1, w / 2, h, 0, Math.PI * 1.45, Math.PI * 1.92); g.stroke();
  g.fillStyle = T.stone;
  const n = 5 + Math.floor(hash2(seed, 2) * 4);
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n - 0.5;
    const sx = x + u * w * 0.8, sy = base + 1 - h * Math.sqrt(Math.max(0, 1 - (u * 2 * 0.8) ** 2));
    const r = w * (0.018 + hash2(seed, 10 + k) * 0.02);
    g.beginPath(); g.ellipse(sx, sy, r * 1.4, r, 0, 0, Math.PI * 2); g.fill();
  }
}

// Ворота-арка с орнаментом на столбах и в замке, по желанию с неоновой обводкой
export function drawGate(g, x, base, w, T, o = {}) {
  const ph = w * 0.72, pw = w * 0.14, L = x - w / 2, R = x + w / 2, ap = base - ph - w * 0.46;
  g.fillStyle = T.col;
  g.fillRect(L, base - ph, pw, ph);
  g.fillRect(R - pw, base - ph, pw, ph);
  const inner = () => {
    g.moveTo(L + pw, base - ph);
    g.quadraticCurveTo(L + pw, base - ph - w * 0.3, x, base - ph - w * 0.34);
    g.quadraticCurveTo(R - pw, base - ph - w * 0.3, R - pw, base - ph);
  };
  g.beginPath();
  g.moveTo(L - w * 0.02, base - ph);
  g.quadraticCurveTo(L - w * 0.02, ap + w * 0.04, x, ap);
  g.quadraticCurveTo(R + w * 0.02, ap + w * 0.04, R + w * 0.02, base - ph);
  g.lineTo(R - pw, base - ph);
  g.quadraticCurveTo(R - pw, base - ph - w * 0.3, x, base - ph - w * 0.34);
  g.quadraticCurveTo(L + pw, base - ph - w * 0.3, L + pw, base - ph);
  g.closePath();
  g.fill();
  // капители
  g.fillRect(L - w * 0.03, base - ph - w * 0.02, pw + w * 0.06, w * 0.04);
  g.fillRect(R - pw - w * 0.03, base - ph - w * 0.02, pw + w * 0.06, w * 0.04);
  if (T.det >= 1) {
    const oc = T.acc(PAL.amber);
    for (const px of [L + pw / 2, R - pw / 2]) {
      for (let k = 0; k < 3; k++) drawOrnament(g, px, base - ph * (0.25 + k * 0.27), pw * 0.8, oc, Math.max(0.6, pw * 0.07));
    }
    drawOrnament(g, x, ap + w * 0.13, w * 0.15, oc, Math.max(0.7, w * 0.012));
  }
  // навершие: шар и полумесяц-рога
  g.fillStyle = T.col;
  g.beginPath(); g.arc(x, ap - w * 0.03, w * 0.03, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,170,120,0.4)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(R + w * 0.02, base - ph); g.quadraticCurveTo(R + w * 0.02, ap + w * 0.04, x, ap); g.stroke();
  g.beginPath(); g.moveTo(R, base); g.lineTo(R, base - ph); g.stroke();
  if (o.neon) {
    const a = 1 - T.fade * 0.5;
    g.beginPath(); inner();
    g.strokeStyle = rgba(PAL.neon, 0.22 * a); g.lineWidth = 5; g.stroke();
    g.strokeStyle = `rgba(170,250,250,${(0.9 * a).toFixed(3)})`; g.lineWidth = 1.3; g.stroke();
  }
}

// Ковры и тұскиіз на верёвке между двумя шестами
const RUG = ['#7e2335', '#1f6a6e', '#8a4a1e', '#5b2a66', '#a8733f'];
export function drawRugLine(g, x, base, w, T, seed) {
  const ph = w * 0.52, L = x - w / 2, R = x + w / 2;
  const ry = base - ph * 0.94, sag = ph * 0.12;
  g.strokeStyle = T.col;
  g.lineWidth = Math.max(1.2, w * 0.025);
  g.beginPath();
  g.moveTo(L, base); g.lineTo(L + w * 0.02, base - ph);
  g.moveTo(R, base); g.lineTo(R - w * 0.02, base - ph);
  g.stroke();
  g.strokeStyle = 'rgba(8,3,10,0.65)';
  g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(L + w * 0.02, ry); g.quadraticCurveTo(x, ry + sag * 2, R - w * 0.02, ry); g.stroke();
  const n = w > 60 ? 3 : 2;
  const inner = w * 0.84, slot = inner / n;
  for (let k = 0; k < n; k++) {
    const cx = L + w * 0.08 + slot * (k + 0.5);
    const u = (cx - L) / w;
    const top = ry + sag * 4 * u * (1 - u) + 1;
    const rw = slot * 0.84, rh = ph * (0.5 + hash2(seed, 10 + k) * 0.28);
    const c = RUG[Math.floor(hash2(seed, 20 + k) * RUG.length)];
    g.fillStyle = T.acc(c);
    g.fillRect(cx - rw / 2, top, rw, rh);
    g.fillStyle = 'rgba(8,3,10,0.22)';
    g.fillRect(cx - rw / 2, top, rw * 0.35, rh);
    if (T.det >= 1) {
      g.strokeStyle = T.acc(PAL.amber);
      g.lineWidth = Math.max(0.6, rw * 0.04);
      g.strokeRect(cx - rw / 2 + rw * 0.1, top + rw * 0.1, rw * 0.8, rh - rw * 0.2);
      drawOrnament(g, cx, top + rh * 0.5, Math.min(rw, rh) * 0.5, T.acc(PAL.felt), Math.max(0.6, rw * 0.05));
      if (T.det >= 2) {
        g.strokeStyle = T.acc(PAL.felt);
        g.lineWidth = 0.6;
        g.beginPath();
        for (let f = cx - rw / 2 + 1; f < cx + rw / 2; f += 2.2) { g.moveTo(f, top + rh); g.lineTo(f, top + rh + 2.5); }
        g.stroke();
      }
    }
  }
}

// Мазар: портал-пештак, бирюзовый купол на барабане, угловые башенки, полумесяц
export function drawMazar(g, x, base, w, T, seed) {
  const bh = w * 0.4, L = x - w / 2;
  const dy = base - bh - w * 0.07;
  const dome = T.acc(mix('#1e8a90', T.col, 0.15));
  g.fillStyle = T.col;
  g.fillRect(x - w * 0.27, dy, w * 0.54, w * 0.08);
  g.fillStyle = dome;
  g.beginPath();
  g.moveTo(x - w * 0.27, dy);
  g.bezierCurveTo(x - w * 0.3, dy - w * 0.3, x - w * 0.04, dy - w * 0.36, x, dy - w * 0.42);
  g.bezierCurveTo(x + w * 0.04, dy - w * 0.36, x + w * 0.3, dy - w * 0.3, x + w * 0.27, dy);
  g.closePath();
  g.fill();
  if (T.det >= 1) {
    g.strokeStyle = 'rgba(8,3,10,0.3)';
    g.lineWidth = 0.8;
    g.beginPath();
    for (const u of [-0.6, -0.25, 0.1, 0.45]) { g.moveTo(x + u * w * 0.27, dy); g.quadraticCurveTo(x + u * w * 0.2, dy - w * 0.3, x, dy - w * 0.42); }
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,190,150,0.45)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(x, dy - w * 0.42); g.bezierCurveTo(x + w * 0.04, dy - w * 0.36, x + w * 0.3, dy - w * 0.3, x + w * 0.27, dy); g.stroke();
  // полумесяц
  g.strokeStyle = T.col;
  g.beginPath(); g.moveTo(x, dy - w * 0.42); g.lineTo(x, dy - w * 0.52); g.stroke();
  g.beginPath(); g.arc(x, dy - w * 0.55, w * 0.035, 0.3, Math.PI - 0.3, true); g.stroke();
  // корпус и башенки
  g.fillStyle = T.col;
  g.fillRect(L, base - bh, w, bh);
  for (const tx of [L - w * 0.02, L + w * 0.96]) {
    g.fillRect(tx, base - bh - w * 0.1, w * 0.06, bh + w * 0.1);
    g.beginPath(); g.arc(tx + w * 0.03, base - bh - w * 0.1, w * 0.03, Math.PI, 0); g.fill();
  }
  // пештак
  const pw = w * 0.44, ph = w * 0.6;
  g.fillRect(x - pw / 2, base - ph, pw, ph);
  g.fillStyle = 'rgba(8,3,10,0.45)';
  g.beginPath();
  g.moveTo(x - pw * 0.3, base);
  g.lineTo(x - pw * 0.3, base - ph * 0.55);
  g.quadraticCurveTo(x - pw * 0.3, base - ph * 0.8, x, base - ph * 0.86);
  g.quadraticCurveTo(x + pw * 0.3, base - ph * 0.8, x + pw * 0.3, base - ph * 0.55);
  g.lineTo(x + pw * 0.3, base);
  g.closePath();
  g.fill();
  if (T.det >= 1) {
    g.strokeStyle = T.acc(mix('#1e8a90', PAL.amber, 0.3));
    g.lineWidth = Math.max(0.6, w * 0.01);
    g.strokeRect(x - pw / 2 + w * 0.02, base - ph + w * 0.02, pw - w * 0.04, ph - w * 0.02);
  }
  g.strokeStyle = 'rgba(255,170,120,0.35)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(x + pw / 2, base); g.lineTo(x + pw / 2, base - ph); g.moveTo(L + w, base); g.lineTo(L + w, base - bh); g.stroke();
}

// Тополь: узкая свеча, ряды тополей вдоль арыков
export function drawPoplar(g, x, base, h, col) {
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(x, base);
  g.quadraticCurveTo(x - h * 0.16, base - h * 0.5, x, base - h);
  g.quadraticCurveTo(x + h * 0.16, base - h * 0.5, x, base);
  g.fill();
}

// Лодка на воде: y = ватерлиния; отражение снизу
export function drawBoat(g, x, y, w, T, seed) {
  const hull = (s) => {
    g.beginPath();
    g.moveTo(x - w / 2, y - s * w * 0.13);
    g.lineTo(x + w / 2 + w * 0.06, y - s * w * 0.16);
    g.lineTo(x + w * 0.36, y);
    g.lineTo(x - w * 0.42, y);
    g.closePath();
  };
  g.fillStyle = rgba('#0c0610', 0.28);
  hull(-0.8); g.fill();
  g.fillStyle = T.col;
  hull(1); g.fill();
  g.strokeStyle = T.col;
  g.lineWidth = 1;
  if (hash2(seed, 1) < 0.5) {
    g.beginPath(); g.moveTo(x - w * 0.05, y - w * 0.13); g.lineTo(x - w * 0.05, y - w * 0.7); g.stroke();
    g.fillStyle = T.acc(PAL.felt);
    g.beginPath(); g.moveTo(x - w * 0.02, y - w * 0.66); g.lineTo(x + w * 0.34, y - w * 0.2); g.lineTo(x - w * 0.02, y - w * 0.18); g.fill();
  } else {
    g.fillRect(x - w * 0.2, y - w * 0.3, w * 0.24, w * 0.16);
    g.fillStyle = 'rgba(255,180,90,0.8)';
    g.fillRect(x - w * 0.14, y - w * 0.26, w * 0.05, w * 0.05);
  }
}

// Ржавый корабль советских времён, сел на мель и накренился
export function drawHulk(g, x, y, w, T, seed) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.06 - hash2(seed, 1) * 0.05);
  g.fillStyle = rgba('#0c0610', 0.3);
  g.fillRect(-w / 2, 0, w * 0.95, w * 0.07);
  g.fillStyle = T.acc(PAL.rustDark);
  g.beginPath();
  g.moveTo(-w / 2, -w * 0.12); g.lineTo(w / 2, -w * 0.15); g.lineTo(w * 0.42, 0); g.lineTo(-w * 0.46, 0); g.closePath();
  g.fill();
  g.fillStyle = T.acc(PAL.rust);
  g.fillRect(-w * 0.3, -w * 0.26, w * 0.28, w * 0.13);
  g.fillRect(-w * 0.24, -w * 0.34, w * 0.14, w * 0.09);
  g.fillStyle = 'rgba(8,3,10,0.6)';
  for (let k = 0; k < 4; k++) g.fillRect(-w * 0.27 + k * w * 0.06, -w * 0.22, w * 0.03, w * 0.03);
  g.strokeStyle = T.acc(PAL.rust);
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(w * 0.15, -w * 0.14); g.lineTo(w * 0.15, -w * 0.48); g.lineTo(w * 0.38, -w * 0.3); g.stroke();
  g.fillStyle = PAL.neon;
  g.fillRect(w * 0.15 - 1, -w * 0.5, 2, 2);
  g.restore();
}

// Шест с бунчуком (тұғ) или под флаг; флаг рисует drawFlag каждый кадр
export function drawPole(g, x, base, h, T, tug) {
  g.strokeStyle = T.col;
  g.lineWidth = Math.max(1, h * 0.03);
  g.beginPath(); g.moveTo(x, base); g.lineTo(x, base - h); g.stroke();
  g.fillStyle = T.col;
  g.beginPath(); g.arc(x, base - h, Math.max(1.2, h * 0.035), 0, Math.PI * 2); g.fill();
  if (tug) {
    g.beginPath();
    g.moveTo(x - h * 0.03, base - h * 0.94);
    g.quadraticCurveTo(x - h * 0.1, base - h * 0.75, x - h * 0.02, base - h * 0.62);
    g.lineTo(x + h * 0.04, base - h * 0.62);
    g.quadraticCurveTo(x + h * 0.08, base - h * 0.78, x + h * 0.03, base - h * 0.94);
    g.fill();
  }
}

// Кострище: кольцо камней (огонь живой, drawFire)
export function drawFirePit(g, x, base, s, T) {
  g.fillStyle = T.stone;
  for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(x + k * 3.2 * s, base - 1, 2 * s, 1.4 * s, 0, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = T.col;
  g.lineWidth = Math.max(1, 1.4 * s);
  g.beginPath(); g.moveTo(x - 7 * s, base); g.lineTo(x, base - 16 * s); g.lineTo(x + 7 * s, base); g.stroke();
}

// ---------------------------------------------------------------- живое, каждый кадр
let puff = null;
function puffSprite() {
  if (puff) return puff;
  puff = makeCanvas(32, 32);
  const g = puff.getContext('2d');
  const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rg.addColorStop(0, 'rgba(160,130,150,0.55)');
  rg.addColorStop(0.6, 'rgba(130,100,130,0.22)');
  rg.addColorStop(1, 'rgba(120,90,120,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 32, 32);
  return puff;
}

// Дымок из шаңырақ: s масштаб (1 = ближняя юрта), уносит ветром вправо
export function drawSmoke(ctx, x, y, s, t, seed, alpha = 1) {
  const sp = puffSprite();
  const ga = ctx.globalAlpha;
  for (let i = 0; i < 5; i++) {
    const u = (t * 0.2 + i / 5 + hash2(seed, i) * 0.12) % 1;
    const r = (3 + u * 15) * s;
    const px = x + (u * u * 36 + Math.sin(t * 0.8 + i * 2 + seed) * 3 * u) * s;
    const py = y - u * 56 * s;
    ctx.globalAlpha = ga * alpha * Math.min(1, u * 6) * (1 - u);
    ctx.drawImage(sp, px - r, py - r, r * 2, r * 2);
  }
  ctx.globalAlpha = ga;
}

export function drawFire(ctx, x, y, s, t, seed, alpha = 1) {
  const f = 0.8 + 0.2 * Math.sin(t * 13 + seed) * Math.sin(t * 7.3 + seed * 2);
  drawGlow(ctx, x, y - 4 * s, 30 * s * f, PAL.amber, 0.4 * alpha);
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * alpha;
  for (let k = 0; k < 3; k++) {
    const h = (8 + 4 * Math.sin(t * (9 + k * 2.3) + seed + k)) * s * (k === 1 ? 1.25 : 0.85);
    const bx = x + (k - 1) * 2.6 * s, sway = Math.sin(t * 6 + k + seed) * 1.5 * s;
    ctx.fillStyle = k === 1 ? 'rgba(255,205,120,0.95)' : 'rgba(255,110,70,0.85)';
    ctx.beginPath();
    ctx.moveTo(bx - 2.4 * s, y);
    ctx.quadraticCurveTo(bx - 2 * s, y - h * 0.6, bx + sway, y - h);
    ctx.quadraticCurveTo(bx + 2 * s, y - h * 0.6, bx + 2.4 * s, y);
    ctx.fill();
  }
  ctx.globalAlpha = ga;
}

// Флаг на ветру: x, y = верх древка, fw, fh = размер полотнища
export function drawFlag(ctx, x, y, fw, fh, color, t, seed, alpha = 1) {
  const n = 6;
  const wave = (u) => Math.sin(t * 5 + seed - u * 3.2) * fh * 0.22 * u;
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 1; i <= n; i++) { const u = i / n; ctx.lineTo(x + u * fw, y + wave(u)); }
  for (let i = n; i >= 0; i--) { const u = i / n; ctx.lineTo(x + u * fw, y + fh * (1 - u * 0.35) + wave(u)); }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(8,3,10,0.25)';
  ctx.fillRect(x, y, 1, fh);
  ctx.globalAlpha = ga;
}
