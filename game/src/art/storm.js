// Пыльная буря: пелена охры поверх мира, летящие навстречу машине полосы и песчинки.
// Рисуется в экранных координатах после частиц и до drawPostFx. Детерминирована: hash и t, без Math.random.
import { hash } from './core.js';

const STREAKS = 70;
const GRAINS = 120;

// drawStorm(ctx, vw, vh, t, { level, push, camX })
//   level 0..1: плотность бури (пелена, число полос); push 0..1: насколько ветер сейчас давит на машину;
//   camX: сдвиг камеры в px, чтобы пыль летела относительно земли, а не прилипала к экрану.
export function drawStorm(ctx, vw, vh, t, { level = 0, push = 0, camX = 0 } = {}) {
  const L = Math.max(0, Math.min(1, level));
  if (L < 0.005) return;
  ctx.save();

  // Пелена: тёплая охра сверху и плотнее у земли, ржавый отсвет малинового неона
  const g = ctx.createLinearGradient(0, 0, 0, vh);
  g.addColorStop(0, `rgba(120,70,48,${0.18 * L})`);
  g.addColorStop(0.55, `rgba(176,112,64,${0.3 * L})`);
  g.addColorStop(1, `rgba(196,128,72,${0.42 * L})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, vw, vh);

  // Клубы: медленно ползущие пятна пыли
  for (let i = 0; i < 6; i++) {
    const sp = 40 + hash(i * 17 + 3) * 50;
    const x = ((hash(i * 31 + 5) * (vw + 600) - t * sp * (0.6 + L) - camX * 0.4) % (vw + 600) + vw + 600) % (vw + 600) - 300;
    const y = vh * (0.35 + hash(i * 13 + 9) * 0.6);
    const r = vh * (0.25 + hash(i * 7 + 1) * 0.25);
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(210,150,90,${0.16 * L})`);
    rg.addColorStop(1, 'rgba(210,150,90,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Полосы ветра: летят справа налево (от финиша на машину), с порывом длиннее и быстрее
  const n = Math.round(STREAKS * L);
  const speed = 700 + 900 * push;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const h1 = hash(i * 97 + 11), h2 = hash(i * 53 + 29), h3 = hash(i * 71 + 41);
    const W = vw + 400;
    const x = ((h1 * W - t * speed * (0.7 + h2 * 0.6) - camX) % W + W) % W - 200;
    const y = h3 * vh + Math.sin(t * 2 + i) * 6;
    const len = (30 + h2 * 70) * (0.6 + push);
    const warm = i % 5 === 0;
    ctx.strokeStyle = warm ? `rgba(255,179,71,${0.35 * L})` : `rgba(235,200,160,${(0.12 + 0.2 * h1) * L})`;
    ctx.lineWidth = warm ? 1.6 : 1 + h3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y - len * 0.06);
    ctx.stroke();
  }

  // Песчинки
  const m = Math.round(GRAINS * L);
  ctx.fillStyle = `rgba(240,205,160,${0.55 * L})`;
  for (let i = 0; i < m; i++) {
    const h1 = hash(i * 13 + 701), h2 = hash(i * 29 + 907), h3 = hash(i * 47 + 311);
    const W = vw + 100;
    const x = ((h1 * W - t * (400 + 500 * h2) * (0.6 + push) - camX * 1.1) % W + W) % W - 50;
    const y = ((h3 * vh + t * (20 + 40 * h2)) % vh);
    const s = 1 + h2 * 1.6;
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}
