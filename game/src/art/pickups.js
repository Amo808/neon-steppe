// Предметы на трассе: монета (бирюзовый неон с қошқар мүйіз) и канистра (янтарная, с каплей топлива).
// Координаты экранные, x, y = центр. t только для анимации.
import { PAL, rgba, drawGlow } from './core.js';
import { drawOrnament } from './ornament.js';

// r = радиус монеты в px; spin: true = вращается вокруг вертикальной оси, false = лицом к зрителю
export function drawCoin(ctx, { x, y, r, spin = true, phase = 0 }, t) {
  const k = spin ? Math.cos(t * 3.2 + phase) : 1;
  const sxk = Math.max(0.12, Math.abs(k));
  const bob = spin ? Math.sin(t * 2.4 + phase) * r * 0.18 : 0;
  ctx.save();
  ctx.translate(x, y + bob);
  drawGlow(ctx, 0, 0, r * 2.6, PAL.neon, 0.55);
  ctx.scale(sxk, 1);
  // ребро: тёмный ободок со смещением, даёт объём при повороте
  ctx.fillStyle = '#0b3a40';
  ctx.beginPath(); ctx.arc(r * 0.12, 0, r, 0, Math.PI * 2); ctx.fill();
  // лицевая сторона
  ctx.fillStyle = '#103f47';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.strokeStyle = PAL.neon;
  ctx.stroke();
  ctx.lineWidth = Math.max(0.6, r * 0.06);
  ctx.strokeStyle = rgba(PAL.neon, 0.55);
  ctx.beginPath(); ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2); ctx.stroke();
  if (sxk > 0.35) drawOrnament(ctx, 0, r * 0.06, r * 1.05, PAL.neon, Math.max(0.8, r * 0.09));
  // блик
  ctx.fillStyle = 'rgba(232,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(-r * 0.38, -r * 0.42, r * 0.22, r * 0.1, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// size = высота канистры в px, angle = наклон по земле (экранные радианы)
export function drawFuelCan(ctx, { x, y, size, angle = 0 }, t) {
  const h = size, w = size * 0.74;
  ctx.save();
  ctx.translate(x, y);
  drawGlow(ctx, 0, 0, size * 1.5, PAL.amber, 0.35 + 0.15 * Math.sin(t * 4));
  ctx.rotate(angle);
  // ручка и горловина
  ctx.strokeStyle = '#6b4416';
  ctx.lineWidth = Math.max(1, size * 0.09);
  ctx.strokeRect(-w * 0.32, -h * 0.66, w * 0.4, h * 0.16);
  ctx.fillStyle = PAL.steel;
  ctx.fillRect(w * 0.14, -h * 0.66, w * 0.2, h * 0.18);
  // корпус
  ctx.fillStyle = PAL.amber;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, size * 0.08);
  else ctx.rect(-w / 2, -h / 2, w, h);
  ctx.fill();
  ctx.strokeStyle = '#7a4a12';
  ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.stroke();
  // штамповка крестом
  ctx.strokeStyle = 'rgba(122,74,18,0.75)';
  ctx.lineWidth = Math.max(0.8, size * 0.05);
  ctx.beginPath();
  ctx.moveTo(-w * 0.36, -h * 0.36); ctx.lineTo(w * 0.36, h * 0.36);
  ctx.moveTo(w * 0.36, -h * 0.36); ctx.lineTo(-w * 0.36, h * 0.36);
  ctx.stroke();
  // пульсирующая неоновая капля топлива
  const p = 0.75 + 0.25 * Math.sin(t * 5);
  ctx.fillStyle = rgba('#fff4dc', p);
  const d = size * 0.2;
  ctx.beginPath();
  ctx.moveTo(0, -d * 1.3);
  ctx.quadraticCurveTo(d, 0, 0, d);
  ctx.quadraticCurveTo(-d, 0, 0, -d * 1.3);
  ctx.fill();
  ctx.restore();
}
