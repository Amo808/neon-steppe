// Аркан: точки зацепа (дрон над ямой, опора ЛЭП с крюком), кольцо досягаемости, верёвка.
import { PAL, drawGlow } from './core.js';

// a: { x, y, groundY, kind: 'drone'|'pylon', size, ready, active }; x, y = точка зацепа на экране,
// groundY = земля под ней, size = px на метр. ready: машина рядом, можно цепляться; active: висим на ней.
export function drawAnchor(ctx, a, t = 0) {
  const s = a.size;
  ctx.save();
  if (a.kind === 'pylon') drawPylon(ctx, a.x, a.y, a.groundY, s);
  else drawDrone(ctx, a.x, a.y, s, t);
  drawRing(ctx, a, t);
  ctx.restore();
}

function drawPylon(ctx, x, y, gy, s) {
  const top = y - s * 0.4;
  const half = s * 0.9;
  ctx.strokeStyle = '#2a1d2b';
  ctx.lineWidth = Math.max(1.5, s * 0.09);
  ctx.beginPath();
  ctx.moveTo(x - half, gy); ctx.lineTo(x - s * 0.18, top);
  ctx.moveTo(x + half, gy); ctx.lineTo(x + s * 0.18, top);
  // решётка
  const n = Math.max(3, Math.round((gy - top) / (s * 1.2)));
  for (let i = 0; i < n; i++) {
    const k0 = i / n, k1 = (i + 1) / n;
    const yA = gy - (gy - top) * k0, yB = gy - (gy - top) * k1;
    const wA = half - (half - s * 0.18) * k0, wB = half - (half - s * 0.18) * k1;
    ctx.moveTo(x - wA, yA); ctx.lineTo(x + wB, yB);
    ctx.moveTo(x + wA, yA); ctx.lineTo(x - wB, yB);
  }
  // траверса и крюк
  ctx.moveTo(x - s * 1.1, top); ctx.lineTo(x + s * 1.1, top);
  ctx.stroke();
  ctx.strokeStyle = '#8c7f78';
  ctx.lineWidth = Math.max(1.2, s * 0.07);
  ctx.beginPath();
  ctx.moveTo(x, top); ctx.lineTo(x, y);
  ctx.arc(x - s * 0.12, y, s * 0.12, 0, Math.PI);
  ctx.stroke();
}

function drawDrone(ctx, x, y, s, t) {
  const bob = Math.sin(t * 2.2 + x * 0.01) * s * 0.06;
  const by = y - s * 0.55 + bob;
  // корпус и лучи
  ctx.fillStyle = '#1b1419';
  ctx.strokeStyle = '#4a3f47';
  ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.beginPath(); ctx.moveTo(x - s * 0.9, by - s * 0.1); ctx.lineTo(x + s * 0.9, by - s * 0.1); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x, by, s * 0.38, s * 0.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // винты (мелькают)
  ctx.strokeStyle = 'rgba(200,220,230,0.55)';
  for (const dx of [-0.9, 0.9]) {
    const w = s * 0.42 * Math.abs(Math.cos(t * 30 + dx));
    ctx.beginPath(); ctx.moveTo(x + dx * s - w, by - s * 0.2); ctx.lineTo(x + dx * s + w, by - s * 0.2); ctx.stroke();
  }
  // глаз и трос с карабином вниз до точки зацепа
  ctx.fillStyle = PAL.crimson;
  ctx.beginPath(); ctx.arc(x + s * 0.18, by + s * 0.02, Math.max(1.2, s * 0.06), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8c7f78';
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.beginPath(); ctx.moveTo(x, by + s * 0.2); ctx.lineTo(x, y); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y + s * 0.08, s * 0.1, 0, Math.PI * 2); ctx.stroke();
}

function drawRing(ctx, a, t) {
  const s = a.size;
  if (a.active) {
    drawGlow(ctx, a.x, a.y, s * 1.2, PAL.amber, 0.7);
    return;
  }
  const pulse = a.ready ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
  const r = s * (a.ready ? 0.95 + 0.15 * pulse : 0.7);
  ctx.strokeStyle = PAL.neon;
  ctx.globalAlpha = a.ready ? 0.95 : 0.4;
  ctx.lineWidth = a.ready ? Math.max(2, s * 0.1) : Math.max(1, s * 0.05);
  ctx.setLineDash(a.ready ? [] : [s * 0.25, s * 0.2]);
  ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (a.ready) drawGlow(ctx, a.x, a.y, s * 1.6, PAL.neon, 0.35 + 0.3 * pulse);
}

// Верёвка от точки (x0, y0) до машины (x1, y1): натянутый плетёный аркан с петлёй на конце.
export function drawRope(ctx, x0, y0, x1, y1, size, t = 0) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#3a2418';
  ctx.lineWidth = Math.max(2.5, size * 0.12);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  // плетение: насечки вдоль верёвки
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / (len || 1), uy = (y1 - y0) / (len || 1);
  ctx.strokeStyle = PAL.amber;
  ctx.lineWidth = Math.max(1, size * 0.045);
  ctx.beginPath();
  const step = Math.max(5, size * 0.35);
  for (let d = step / 2; d < len; d += step) {
    const px = x0 + ux * d, py = y0 + uy * d;
    ctx.moveTo(px - uy * 2 - ux * 1.5, py + ux * 2 - uy * 1.5);
    ctx.lineTo(px + uy * 2 + ux * 1.5, py - ux * 2 + uy * 1.5);
  }
  ctx.stroke();
  ctx.strokeStyle = '#3a2418';
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.beginPath(); ctx.arc(x0, y0, size * 0.18, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

// Беркут: x, y = лапы (точка зацепа), size = px на метр; flap: фаза взмаха; ready: можно зацепиться; carrying: несёт машину
export function drawEagle(ctx, e, t = 0) {
  const s = e.size;
  const flap = Math.sin(t * (e.carrying ? 11 : 6) + (e.phase || 0));
  const span = s * 1.9;
  const by = e.y - s * 0.55;
  ctx.save();
  ctx.lineJoin = 'round';
  // крылья: два ломаных клина, кончики «пальцами»
  const wing = (dir) => {
    const tipY = by - flap * s * 0.9;
    ctx.beginPath();
    ctx.moveTo(e.x, by - s * 0.05);
    ctx.lineTo(e.x + dir * span * 0.45, by - s * 0.25 - flap * s * 0.45);
    ctx.lineTo(e.x + dir * span, tipY);
    for (let k = 0; k < 4; k++) ctx.lineTo(e.x + dir * (span - k * s * 0.18), tipY + s * (0.18 + 0.05 * k));
    ctx.lineTo(e.x + dir * span * 0.35, by + s * 0.22);
    ctx.closePath();
    ctx.fillStyle = '#3a2418';
    ctx.fill();
    ctx.strokeStyle = PAL.amber;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(1, s * 0.04);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  wing(-1); wing(1);
  // тело, белый «штаны» и хвост
  ctx.fillStyle = '#2a1a12';
  ctx.beginPath(); ctx.ellipse(e.x, by + s * 0.05, s * 0.3, s * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9cbb8';
  ctx.beginPath(); ctx.ellipse(e.x, by + s * 0.3, s * 0.18, s * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  // голова с колпачком-томогой и бирюзовым кибер-глазом
  ctx.fillStyle = '#c9a26a';
  ctx.beginPath(); ctx.arc(e.x + s * 0.16, by - s * 0.42, s * 0.17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.crimson;
  ctx.beginPath(); ctx.arc(e.x + s * 0.14, by - s * 0.48, s * 0.13, Math.PI, 0); ctx.fill();
  ctx.fillStyle = PAL.neon;
  ctx.beginPath(); ctx.arc(e.x + s * 0.25, by - s * 0.42, Math.max(1, s * 0.05), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.moveTo(e.x + s * 0.32, by - s * 0.4); ctx.lineTo(e.x + s * 0.44, by - s * 0.34); ctx.lineTo(e.x + s * 0.3, by - s * 0.32); ctx.fill();
  // лапы
  ctx.strokeStyle = '#c9a26a';
  ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.beginPath(); ctx.moveTo(e.x - s * 0.06, by + s * 0.4); ctx.lineTo(e.x, e.y); ctx.moveTo(e.x + s * 0.06, by + s * 0.4); ctx.lineTo(e.x, e.y); ctx.stroke();
  if (!e.carrying) drawRing(ctx, { x: e.x, y: e.y, size: s, ready: e.ready, active: false }, t);
  ctx.restore();
}
