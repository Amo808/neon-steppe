// Частицы (пыль, искры, вспышка приземления) и пост-эффекты (виньетка, зерно, дымка).
// Частицы в фиксированном пуле, случайность из собственного ГПСЧ, никакого Math.random.
import { PAL, hash2, lcg, ctxScale, makeCanvas, CanvasCache } from './core.js';

const DUST = 0, SPARK = 1, RING = 2;
const CAP = 420;

export function createParticles(seed = 12345) {
  return {
    seed, n: 0, head: 0,
    type: new Uint8Array(CAP), life: new Float32Array(CAP), max: new Float32Array(CAP),
    x: new Float32Array(CAP), y: new Float32Array(CAP), vx: new Float32Array(CAP), vy: new Float32Array(CAP),
    size: new Float32Array(CAP),
  };
}

function spawn(p, type, x, y, vx, vy, life, size) {
  const i = p.head;
  p.head = (p.head + 1) % CAP;
  if (p.n < CAP) p.n++;
  p.type[i] = type; p.x[i] = x; p.y[i] = y; p.vx[i] = vx; p.vy[i] = vy;
  p.life[i] = life; p.max[i] = life; p.size[i] = size;
}

// Пыль из-под колеса. speed в px/с экрана (модуль скорости машины), x, y = точка контакта
export function emitDust(p, x, y, speed = 200) {
  const n = Math.min(4, 1 + Math.floor(Math.abs(speed) / 160));
  for (let k = 0; k < n; k++) {
    const r1 = lcg(p), r2 = lcg(p), r3 = lcg(p);
    spawn(p, DUST, x + (r1 - 0.5) * 10, y - 2, -Math.sign(speed || 1) * (30 + r2 * Math.abs(speed) * 0.25), -20 - r3 * 50, 0.7 + r1 * 0.7, 4 + r2 * 6);
  }
}

export function emitSparks(p, x, y, count = 16) {
  for (let k = 0; k < count; k++) {
    const a = -Math.PI * (0.1 + lcg(p) * 0.8);
    const v = 160 + lcg(p) * 320;
    spawn(p, SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v, 0.25 + lcg(p) * 0.35, 1 + lcg(p) * 1.5);
  }
}

// Вспышка при приземлении: кольцо + веер пыли. power 0..1
export function emitLanding(p, x, y, power = 1) {
  spawn(p, RING, x, y, 0, 0, 0.35, 30 + power * 50);
  for (let k = 0; k < 10 * power + 4; k++) {
    const dir = k % 2 ? 1 : -1;
    spawn(p, DUST, x + dir * lcg(p) * 20, y - 2, dir * (40 + lcg(p) * 140 * power), -10 - lcg(p) * 60, 0.6 + lcg(p) * 0.6, 5 + lcg(p) * 8);
  }
}

export function updateParticles(p, dt) {
  for (let i = 0; i < p.n; i++) {
    if (p.life[i] <= 0) continue;
    p.life[i] -= dt;
    const t = p.type[i];
    if (t === DUST) { p.vx[i] *= 1 - 2.2 * dt; p.vy[i] = p.vy[i] * (1 - 1.5 * dt) - 8 * dt; p.size[i] += 14 * dt; }
    else if (t === SPARK) { p.vy[i] += 900 * dt; }
    p.x[i] += p.vx[i] * dt;
    p.y[i] += p.vy[i] * dt;
  }
}

// Сдвинуть все частицы (если камера двигает мир, а частицы хранятся в экранных координатах)
export function shiftParticles(p, dx, dy) {
  for (let i = 0; i < p.n; i++) { p.x[i] += dx; p.y[i] += dy; }
}

let puff = null;
function buildPuff() {
  const c = makeCanvas(48, 48);
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  rg.addColorStop(0, 'rgba(160,104,106,0.85)');
  rg.addColorStop(0.55, 'rgba(140,86,96,0.4)');
  rg.addColorStop(1, 'rgba(120,70,90,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 48, 48);
  return c;
}

export function drawParticles(ctx, p) {
  if (!puff) puff = buildPuff();
  ctx.save();
  // пыль: обычное смешивание, тёплая серо-розовая
  for (let i = 0; i < p.n; i++) {
    if (p.life[i] <= 0 || p.type[i] !== DUST) continue;
    const k = p.life[i] / p.max[i];
    const r = p.size[i] * 1.5;
    ctx.globalAlpha = k * k * 0.32;
    ctx.drawImage(puff, p.x[i] - r, p.y[i] - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < p.n; i++) {
    if (p.life[i] <= 0) continue;
    const k = p.life[i] / p.max[i];
    if (p.type[i] === SPARK) {
      ctx.strokeStyle = k > 0.6 ? `rgba(255,214,150,${(k * 0.9).toFixed(3)})` : `rgba(255,150,60,${k.toFixed(3)})`;
      ctx.lineWidth = p.size[i];
      ctx.beginPath(); ctx.moveTo(p.x[i], p.y[i]); ctx.lineTo(p.x[i] - p.vx[i] * 0.018, p.y[i] - p.vy[i] * 0.018); ctx.stroke();
    } else if (p.type[i] === RING) {
      const r = p.size[i] * (1 - k * 0.7);
      ctx.strokeStyle = `rgba(45,226,230,${(k * 0.8).toFixed(3)})`;
      ctx.lineWidth = 2 + 4 * k;
      ctx.beginPath(); ctx.ellipse(p.x[i], p.y[i], r * 1.6, r * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
      const g = ctx.createRadialGradient(p.x[i], p.y[i], 0, p.x[i], p.y[i], r * 1.4);
      g.addColorStop(0, `rgba(255,200,140,${(k * 0.35).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,200,140,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x[i] - r * 1.5, p.y[i] - r * 1.5, r * 3, r * 3);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- пост-эффекты
const fxCache = new CanvasCache(8);
const patCache = new WeakMap();

function buildGrain() {
  const S = 160;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    // зерно уже с альфой: светлые и тёмные крупинки, обычное смешивание (overlay дорогой)
    const v = hash2(i, 901);
    const light = v > 0.5;
    const a = Math.abs(v - 0.5) * 2;
    const c = light ? 255 : 0;
    img.data[i * 4] = c; img.data[i * 4 + 1] = c; img.data[i * 4 + 2] = c;
    img.data[i * 4 + 3] = Math.floor(a * a * 255);
  }
  g.putImageData(img, 0, 0);
  return c;
}

function buildVignette(vw, vh, dpr) {
  const c = makeCanvas(Math.ceil(vw * dpr), Math.ceil(vh * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const r = Math.hypot(vw, vh) / 2;
  const v = g.createRadialGradient(vw / 2, vh * 0.55, r * 0.45, vw / 2, vh * 0.55, r * 1.05);
  v.addColorStop(0, 'rgba(8,4,14,0)');
  v.addColorStop(1, 'rgba(8,4,14,0.62)');
  g.fillStyle = v;
  g.fillRect(0, 0, vw, vh);
  // приземная дымка тёплым у низа
  const h = g.createLinearGradient(0, vh * 0.75, 0, vh);
  h.addColorStop(0, 'rgba(110,40,60,0)');
  h.addColorStop(1, 'rgba(60,20,40,0.25)');
  g.fillStyle = h;
  g.fillRect(0, vh * 0.75, vw, vh * 0.25);
  return c;
}

export function drawPostFx(ctx, vw, vh, t = 0, opts = {}) {
  const dpr = ctxScale(ctx);
  ctx.save();
  ctx.drawImage(fxCache.get(`vig:${vw}x${vh}@${dpr}`, buildVignette.bind(null, vw, vh, dpr)), 0, 0, vw, vh);
  if (opts.grain !== false) {
    const grain = fxCache.get('grain', buildGrain);
    let pat = patCache.get(ctx);
    if (!pat) { pat = ctx.createPattern(grain, 'repeat'); patCache.set(ctx, pat); }
    const f = Math.floor(t * 24);
    ctx.translate(-Math.floor(hash2(f, 1) * 160), -Math.floor(hash2(f, 2) * 160));
    ctx.globalAlpha = opts.grainAlpha ?? 0.06;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, vw + 160, vh + 160);
  }
  ctx.restore();
  // вспышка экрана (например при ударе): opts.flash 0..1
  if (opts.flash > 0) {
    ctx.fillStyle = `rgba(255,220,180,${(opts.flash * 0.35).toFixed(3)})`;
    ctx.fillRect(0, 0, vw, vh);
  }
}

export { PAL };
