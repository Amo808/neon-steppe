// Обучение управлению в прыжке: знак «Держи нос ровно» перед первым трамплином,
// индикатор приземления над машиной и подсказка «нос вниз / нос вверх» для клавиатуры.
// Только canvas, экранные координаты (y вниз), t только для анимации. Состояние не трогает.
import { PAL, FONT, rgba, drawGlow, flicker } from './core.js';
import { drawOrnament } from './ornament.js';

// Цвета индикатора по риску приземления: зелёный = сядет на колёса, янтарь = на грани, малиновый = авария
export const RISK_COLOR = { safe: '#4dff9a', edge: PAL.amber, crash: PAL.crimson };

// Щит на двух стойках: тёмная табличка, янтарная неоновая рамка, бирюзовый текст и пиктограмма:
// машинка параллельно склону. x = середина, y = земля, size = высота таблички в px.
export function drawTutorialSign(ctx, { x, y, size, lines = ['ДЕРЖИ НОС', 'РОВНО'] }, t) {
  const h = size;
  const fs = Math.round(Math.max(10, h * 0.2));
  ctx.save();
  ctx.font = `800 ${fs}px ${FONT}`;
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const w = Math.max(tw + fs * 3.4, h * 1.5); // по бокам место под орнамент, чтобы не налезал на текст
  const postH = h * 0.75;
  const top = y - postH - h;
  const f = flicker(t, x * 0.41 + 3);
  // стойки
  ctx.fillStyle = PAL.steelDark;
  const pw = Math.max(2, h * 0.05);
  for (const px of [x - w * 0.32, x + w * 0.32]) ctx.fillRect(px - pw / 2, y - postH - 2, pw, postH + 2);
  // табличка
  drawGlow(ctx, x, top + h / 2, w * 0.75, PAL.amber, 0.16 * f);
  ctx.fillStyle = 'rgba(12,6,14,0.92)';
  ctx.fillRect(x - w / 2, top, w, h);
  ctx.strokeStyle = rgba(PAL.amber, 0.45 + 0.5 * f);
  ctx.lineWidth = Math.max(1.2, h * 0.025);
  ctx.strokeRect(x - w / 2 + 2, top + 2, w - 4, h - 4);
  // қошқар мүйіз по верхним углам
  const os = fs * 0.9;
  drawOrnament(ctx, x - w / 2 + os * 0.75, top + os * 0.7, os, rgba(PAL.amber, 0.8), Math.max(1, fs * 0.08));
  drawOrnament(ctx, x + w / 2 - os * 0.75, top + os * 0.7, os, rgba(PAL.amber, 0.8), Math.max(1, fs * 0.08));
  // текст
  ctx.fillStyle = PAL.neon;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, x, top + h * 0.24 + i * fs * 1.1));
  // пиктограмма: склон и машинка вдоль него, по бокам дуговые стрелки
  const gy = top + h * 0.8;
  const slope = -0.28;
  const L = w * 0.36;
  ctx.strokeStyle = rgba(PAL.amber, 0.7);
  ctx.lineWidth = Math.max(1, h * 0.02);
  ctx.beginPath();
  ctx.moveTo(x - L, gy - Math.tan(slope) * -L);
  ctx.lineTo(x + L, gy - Math.tan(slope) * L);
  ctx.stroke();
  ctx.save();
  ctx.translate(x, gy - h * 0.07);
  ctx.rotate(slope);
  const cw = L * 0.9, ch = h * 0.07;
  ctx.fillStyle = PAL.neon;
  ctx.fillRect(-cw / 2, -ch, cw, ch);
  ctx.fillRect(cw * 0.05, -ch * 2.1, cw * 0.28, ch * 1.2);
  ctx.beginPath();
  ctx.arc(-cw * 0.3, 0, ch * 0.7, 0, Math.PI * 2);
  ctx.arc(cw * 0.3, 0, ch * 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

// Дуговая стрелка вращения. dir = 1 по часовой (нос вниз), -1 против (нос вверх). r = радиус.
export function drawSpinArrow(ctx, cx, cy, r, dir, color, lw = 2) {
  const a0 = dir > 0 ? -Math.PI * 0.95 : -Math.PI * 0.05;
  const a1 = dir > 0 ? -Math.PI * 0.15 : -Math.PI * 0.85;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1, dir < 0);
  ctx.stroke();
  // наконечник по касательной в конце дуги
  const ex = cx + Math.cos(a1) * r, ey = cy + Math.sin(a1) * r;
  const tang = a1 + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
  const s = lw * 3;
  ctx.beginPath();
  ctx.moveTo(ex + Math.cos(tang) * s, ey + Math.sin(tang) * s);
  ctx.lineTo(ex + Math.cos(tang + 2.5) * s, ey + Math.sin(tang + 2.5) * s);
  ctx.lineTo(ex + Math.cos(tang - 2.5) * s, ey + Math.sin(tang - 2.5) * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Индикатор приземления: пунктир = уклон земли под машиной, яркая полоса = корпус (нос справа),
// клин между ними и кольцевая шкала со стороны носа окрашены по риску.
// ground, pitch: экранные углы (canvas, плюс = по часовой); zones: {safeUp, crashUp, safeDown, crashDown} в рад.
export function drawLandingGauge(ctx, { x, y, r, ground, pitch, risk, zones, alpha = 1 }, t) {
  const col = RISK_COLOR[risk] ?? RISK_COLOR.safe;
  const rel = pitch - ground; // экранный: минус = нос выше уклона
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  // подложка
  ctx.fillStyle = 'rgba(10,6,16,0.55)';
  ctx.beginPath(); ctx.arc(0, 0, r + 7, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(ground);
  // шкала зон со стороны носа: вверх (минус) и вниз (плюс)
  const ring = (a0, a1, c) => {
    ctx.strokeStyle = c;
    ctx.beginPath(); ctx.arc(0, 0, r + 2, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke();
  };
  ctx.lineWidth = 3;
  ctx.globalAlpha *= 0.75;
  ring(0, -zones.safeUp, rgba(RISK_COLOR.safe, 0.55));
  ring(-zones.safeUp, -zones.crashUp, rgba(RISK_COLOR.edge, 0.55));
  ring(-zones.crashUp, -Math.PI * 0.62, rgba(RISK_COLOR.crash, 0.55));
  ring(0, zones.safeDown, rgba(RISK_COLOR.safe, 0.55));
  ring(zones.safeDown, zones.crashDown, rgba(RISK_COLOR.edge, 0.55));
  ring(zones.crashDown, Math.PI * 0.62, rgba(RISK_COLOR.crash, 0.55));
  ctx.globalAlpha /= 0.75;
  // уклон: пунктир
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(239,230,242,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
  ctx.setLineDash([]);
  // клин отклонения на стороне носа
  ctx.fillStyle = rgba(col, 0.28);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, Math.min(0, rel), Math.max(0, rel)); ctx.closePath(); ctx.fill();
  // корпус
  ctx.rotate(rel);
  drawGlow(ctx, r * 0.85, 0, r * 0.55, col, 0.5 + 0.15 * Math.sin(t * 9));
  ctx.strokeStyle = col;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-r * 0.8, 0); ctx.lineTo(r * 0.8, 0); ctx.stroke();
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(r * 0.92, 0, 4, 0, Math.PI * 2); ctx.fill(); // нос
  ctx.fillRect(r * 0.05, -7, r * 0.3, 4); // кабина
  ctx.restore();
}

// Подсказка для клавиатуры: «← нос вниз» слева и «нос вверх →» справа от индикатора, с дуговыми стрелками.
export function drawAirHint(ctx, { x, y, gap, alpha = 1, fs = 14 }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `700 ${fs}px ${FONT}`;
  ctx.textBaseline = 'middle';
  const items = [
    { text: '← нос вниз', dir: 1, side: -1, col: PAL.crimson },
    { text: 'нос вверх →', dir: -1, side: 1, col: PAL.neon },
  ];
  for (const it of items) {
    const tw = ctx.measureText(it.text).width;
    const ar = fs * 0.75;
    const w = tw + ar * 2 + fs * 1.6;
    const h = fs * 2.2;
    const bx = it.side < 0 ? x - gap - w : x + gap;
    ctx.fillStyle = 'rgba(10,6,16,0.72)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, y - h / 2, w, h, 6); else ctx.rect(bx, y - h / 2, w, h);
    ctx.fill();
    ctx.strokeStyle = rgba(it.col, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
    // стрелка у внешнего края, текст ближе к индикатору
    const ax = it.side < 0 ? bx + fs * 0.6 + ar : bx + w - fs * 0.6 - ar;
    drawSpinArrow(ctx, ax, y + ar * 0.35, ar, it.dir, it.col, Math.max(1.5, fs * 0.13));
    ctx.fillStyle = '#efe6f2';
    ctx.textAlign = it.side < 0 ? 'right' : 'left';
    ctx.fillText(it.text, it.side < 0 ? bx + w - fs * 0.6 : bx + fs * 0.6, y + 1);
  }
  ctx.restore();
}
