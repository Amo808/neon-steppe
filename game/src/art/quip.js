// Облачко реплики водителя: тёмная плашка с бирюзовой рамкой и хвостиком к кабине.
import { PAL, FONT } from './core.js';

// q: { x, y, text, alpha, fs }; x, y = кончик хвостика (над головой водителя)
export function drawQuip(ctx, q) {
  const fs = q.fs ?? 15;
  ctx.save();
  ctx.globalAlpha = q.alpha ?? 1;
  ctx.font = `700 ${fs}px ${FONT}`;
  const tw = ctx.measureText(q.text).width;
  const padX = fs * 0.7, h = fs * 1.9, w = tw + padX * 2;
  const bx = Math.round(q.x - w * 0.3), by = Math.round(q.y - h - fs * 0.7);
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(bx + r, by);
  ctx.arcTo(bx + w, by, bx + w, by + h, r);
  ctx.arcTo(bx + w, by + h, bx, by + h, r);
  ctx.lineTo(q.x + fs * 0.35, by + h);
  ctx.lineTo(q.x, q.y);
  ctx.lineTo(q.x - fs * 0.25, by + h);
  ctx.arcTo(bx, by + h, bx, by, r);
  ctx.arcTo(bx, by, bx + w, by, r);
  ctx.closePath();
  ctx.fillStyle = 'rgba(14,8,20,0.92)';
  ctx.fill();
  ctx.strokeStyle = PAL.neon;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#f3ecf5';
  ctx.textBaseline = 'middle';
  ctx.fillText(q.text, bx + padX, by + h / 2 + 1);
  ctx.restore();
}
