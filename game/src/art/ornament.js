// Казахский орнамент «қошқар мүйіз» (бараньи рога): стебель и две спирали, завитые наружу и вниз,
// снизу малая пара рогов. Рисуется линией в локальных единицах, size = высота мотива в пикселях.

const HORN = buildHorn(26);

function buildHorn(n) {
  // Левый рог в единичных координатах: центр спирали (-0.3, -0.1), старт в (0, -0.1)
  const pts = [];
  const cx = -0.3, cy = -0.1, r0 = 0.3;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const th = -u * Math.PI * 2.15;
    const r = r0 * (1 - 0.78 * u);
    pts.push([cx + r * Math.cos(th), cy + r * Math.sin(th)]);
  }
  return pts;
}

function hornPath(ctx, sx, sy, ox, oy, k) {
  ctx.moveTo(ox + HORN[0][0] * sx * k, oy + HORN[0][1] * sy * k);
  for (let i = 1; i < HORN.length; i++) ctx.lineTo(ox + HORN[i][0] * sx * k, oy + HORN[i][1] * sy * k);
}

export function drawOrnament(ctx, x, y, size, color, lineWidth) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = lineWidth ?? Math.max(1, size * 0.075);
  const s = size;
  ctx.beginPath();
  // стебель
  ctx.moveTo(0, 0.42 * s);
  ctx.lineTo(0, -0.1 * s);
  // верхние рога: от вершины стебля в обе стороны
  hornPath(ctx, s, s, 0, 0, 1);
  hornPath(ctx, -s, s, 0, 0, 1);
  // нижние малые рога, завиты вверх
  hornPath(ctx, s, -s, 0, 0.32 * s, 0.55);
  hornPath(ctx, -s, -s, 0, 0.32 * s, 0.55);
  ctx.stroke();
  // ромб-бутон наверху
  ctx.beginPath();
  ctx.moveTo(0, -0.34 * s);
  ctx.lineTo(0.07 * s, -0.24 * s);
  ctx.lineTo(0, -0.15 * s);
  ctx.lineTo(-0.07 * s, -0.24 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Бордюр из повторяющихся мотивов по отрезку (для арки, войлока)
export function drawOrnamentBand(ctx, x0, y, x1, size, color, lw) {
  const step = size * 0.95;
  const n = Math.max(1, Math.floor((x1 - x0) / step));
  const off = (x1 - x0 - n * step) / 2 + step / 2;
  for (let i = 0; i < n; i++) drawOrnament(ctx, x0 + off + i * step, y, size, color, lw);
}
