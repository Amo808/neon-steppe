// Придорожное: километровые столбы с метрами и знаки «ҚАУІП» перед трамплинами.
// Расстановка (roadsidePlan) чистая и детерминированная, рисование только на canvas, без картинок.
// Координаты рисования экранные: x = ось столба, y = земля под ним; t только для анимации.
import { PAL, FONT, rgba, drawGlow, flicker } from './core.js';
import { drawOrnament } from './ornament.js';

export const SIGN_BEFORE = { min: 15, max: 30, pref: 22 }; // м до начала трамплина

const inGap = (x, gaps, m) => gaps.some((g) => x > g.x0 - m && x < g.x1 + m);
const inRamp = (x, ramps, m) => ramps.some((r) => x > r.x - m && x < r.x + r.len + r.drop + m);
const nearObstacle = (x, obstacles, m) => obstacles.some((o) => Math.abs(x - o.x) < (o.w || 0) / 2 + m);

// Мировые x столбов и знаков. Столб d стоит на START_X + d; если там провал или трамплин,
// он отодвигается к ближайшему краю (иначе стоял бы на дне расщелины или на взлёте).
// Знак ставится за SIGN_BEFORE.min..max м до трамплина, в точке без провала, трамплина и ящика.
export function roadsidePlan({ startX, finishX, ramps = [], gaps = [], obstacles = [], step = 100 }) {
  const posts = [];
  for (let d = step; startX + d < finishX - 20; d += step) {
    let x = startX + d;
    for (let k = 0; k <= 40 && (inGap(x, gaps, 1) || inRamp(x, ramps, 1)); k++) {
      const a = startX + d - k * 0.5, b = startX + d + k * 0.5;
      if (!inGap(b, gaps, 1) && !inRamp(b, ramps, 1)) { x = b; break; }
      if (!inGap(a, gaps, 1) && !inRamp(a, ramps, 1)) { x = a; break; }
    }
    posts.push({ x, d });
  }
  const signs = [];
  for (const r of ramps) {
    const offs = [SIGN_BEFORE.pref];
    for (let o = 0.5; o <= SIGN_BEFORE.max - SIGN_BEFORE.min; o += 0.5) offs.push(SIGN_BEFORE.pref + o, SIGN_BEFORE.pref - o);
    const ok = (x) => !inGap(x, gaps, 1) && !inRamp(x, ramps, 1) && !nearObstacle(x, obstacles, 1.2);
    const off = offs.find((o) => o >= SIGN_BEFORE.min && o <= SIGN_BEFORE.max && ok(r.x - o)) ?? SIGN_BEFORE.pref;
    signs.push({ x: r.x - off, rampX: r.x });
  }
  return { posts, signs };
}

// Столб с метрами: тёмная стойка, табличка с бирюзовым неоном и янтарный огонёк сверху.
// h = высота стойки в px, label = текст таблички
export function drawMilepost(ctx, { x, y, h, label }, t) {
  const pw = Math.max(2, h * 0.06);
  const fs = Math.round(Math.max(10, Math.min(15, h * 0.28)));
  ctx.save();
  ctx.font = `700 ${fs}px ${FONT}`;
  const tw = ctx.measureText(label).width;
  const bw = tw + fs * 0.9, bh = fs * 1.45;
  const by = y - h - bh;
  // стойка с полосами
  ctx.fillStyle = PAL.steelDark;
  ctx.fillRect(x - pw / 2, y - h, pw, h);
  ctx.fillStyle = rgba(PAL.neon, 0.5);
  for (let k = 1; k <= 2; k++) ctx.fillRect(x - pw / 2, y - h * (0.18 + 0.2 * k), pw, Math.max(1, pw * 0.4));
  // табличка
  const f = flicker(t, x * 0.37);
  drawGlow(ctx, x, by + bh / 2, bw * 0.8, PAL.neon, 0.22 * f);
  ctx.fillStyle = 'rgba(10,6,16,0.88)';
  ctx.fillRect(x - bw / 2, by, bw, bh);
  ctx.strokeStyle = rgba(PAL.neon, 0.35 + 0.55 * f);
  ctx.lineWidth = Math.max(1, fs * 0.1);
  ctx.strokeRect(x - bw / 2, by, bw, bh);
  ctx.fillStyle = PAL.neon;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, by + bh / 2 + 1);
  // огонёк-навершие с орнаментом
  const cy = by - fs * 0.5;
  drawGlow(ctx, x, cy, fs * 0.9, PAL.amber, 0.5 * (0.7 + 0.3 * Math.sin(t * 3 + x)));
  drawOrnament(ctx, x, cy, fs * 0.9, PAL.amber, Math.max(1, fs * 0.09));
  ctx.restore();
}

// Знак «ҚАУІП»: малиновый неоновый треугольник с янтарным «!», под ним табличка с надписью.
// size = высота треугольника в px
export function drawWarningSign(ctx, { x, y, size, text = 'ҚАУІП' }, t) {
  const s = size;
  const poleH = s * 1.1;
  const fs = Math.round(Math.max(9, s * 0.3));
  const f = flicker(t, x * 0.53 + 7);
  const pulse = 0.75 + 0.25 * Math.sin(t * 5);
  ctx.save();
  ctx.fillStyle = PAL.steelDark;
  ctx.fillRect(x - Math.max(1.5, s * 0.05), y - poleH, Math.max(3, s * 0.1), poleH);
  // табличка с надписью на стойке
  ctx.font = `800 ${fs}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const bw = tw + fs * 0.8, bh = fs * 1.35;
  const by = y - poleH * 0.55 - bh / 2;
  ctx.fillStyle = 'rgba(14,6,12,0.9)';
  ctx.fillRect(x - bw / 2, by, bw, bh);
  ctx.strokeStyle = rgba(PAL.amber, 0.5 + 0.4 * f);
  ctx.lineWidth = Math.max(1, fs * 0.09);
  ctx.strokeRect(x - bw / 2, by, bw, bh);
  ctx.fillStyle = PAL.amber;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, by + bh / 2 + 1);
  // треугольник
  const ty = y - poleH;          // нижняя сторона
  const top = ty - s;
  const half = s * 0.6;
  drawGlow(ctx, x, ty - s * 0.45, s * 1.2, PAL.crimson, 0.45 * f * pulse);
  ctx.beginPath();
  ctx.moveTo(x, top); ctx.lineTo(x + half, ty); ctx.lineTo(x - half, ty); ctx.closePath();
  ctx.fillStyle = 'rgba(30,6,16,0.92)';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(PAL.crimson, 0.4 + 0.6 * f);
  ctx.lineWidth = Math.max(1.5, s * 0.09);
  ctx.stroke();
  // «!»
  ctx.fillStyle = rgba(PAL.amber, 0.6 + 0.4 * f);
  const ew = Math.max(1.5, s * 0.09);
  ctx.fillRect(x - ew / 2, top + s * 0.32, ew, s * 0.36);
  ctx.beginPath(); ctx.arc(x, ty - s * 0.16, ew * 0.65, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
