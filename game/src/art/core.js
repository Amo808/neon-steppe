// Общие вещи арт-модуля: палитра, детерминированный хеш и шум, кэш offscreen-холстов.
// Никакого Math.random: всё случайное берётся из хеша от координаты или индекса.

export const PAL = {
  // небо
  skyTop: '#07061a',
  skyHigh: '#110f3c',
  skyMid: '#2b1450',
  skyDusk: '#5e1d4b',
  skyCrimson: '#a2344f',
  skyEmber: '#d4653f',
  skyHorizon: '#e89052',
  haze: '#7c3b55',       // цвет дымки у горизонта
  hazeCold: '#56477e',   // холодная дымка дальних слоёв
  // земля
  soilTop: '#43222f',
  soilMid: '#26121d',
  soilDeep: '#0c060c',
  soilLight: '#5a3340',
  // акценты
  neon: '#2de2e6',
  neonSoft: 'rgba(45,226,230,0.35)',
  amber: '#ffb347',
  crimson: '#ff3d6e',
  // материалы
  rustHi: '#9a5434',
  rust: '#6b3424',
  rustDark: '#33181a',
  steel: '#4a4651',
  steelDark: '#231e27',
  ink: '#0d070d',
  felt: '#cdb48f',
  feltDark: '#8f7458',
  feltRed: '#7e2335',
  wood: '#a8733f',
  woodDark: '#5c3a20',
  bronze: '#c98d4e',
};

// Целочисленный хеш -> [0, 1)
export function hash(n) {
  let i = (n | 0) ^ 0x9e3779b9;
  i = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  i = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  i ^= i >>> 16;
  return (i >>> 0) / 4294967296;
}
export const hash2 = (a, b) => hash(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263));

// Гладкий шум значения по x (период 1), детерминированный, seed разводит слои
export function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash2(i, seed) * (1 - u) + hash2(i + 1, seed) * u;
}
export function fbm(x, seed = 0, oct = 3) {
  let a = 0.5, s = 0, n = 0;
  for (let o = 0; o < oct; o++) { s += noise1(x, seed + o * 17) * a; n += a; x *= 2.03; a *= 0.5; }
  return s / n;
}

// Детерминированный ГПСЧ для частиц (состояние живёт в объекте частиц)
export function lcg(state) {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

export function mix(c1, c2, k) {
  const a = parseHex(c1), b = parseHex(c2);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}
export function rgba(hex, alpha) {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
const hexCache = new Map();
function parseHex(c) {
  let v = hexCache.get(c);
  if (v) return v;
  if (c.startsWith('rgb')) v = c.match(/[\d.]+/g).slice(0, 3).map(Number);
  else {
    const h = c.replace('#', '');
    v = [0, 2, 4].map((o) => parseInt(h.slice(o, o + 2), 16));
  }
  hexCache.set(c, v);
  return v;
}

// Масштаб устройства, уже применённый к контексту (dpr), чтобы кэш был чётким
export function ctxScale(ctx) {
  const m = ctx.getTransform ? ctx.getTransform() : null;
  return m ? Math.max(1, Math.hypot(m.a, m.b)) : 1;
}

export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  return c;
}

// Небольшой LRU-кэш холстов
export class CanvasCache {
  constructor(limit = 48) { this.limit = limit; this.map = new Map(); }
  get(key, build) {
    let v = this.map.get(key);
    if (v) { this.map.delete(key); this.map.set(key, v); return v; }
    v = build();
    this.map.set(key, v);
    if (this.map.size > this.limit) this.map.delete(this.map.keys().next().value);
    return v;
  }
  clear() { this.map.clear(); }
}

// Мерцание неона: 1 почти всегда, редкие провалы. Детерминированно от t и seed.
export function flicker(t, seed) {
  const slot = Math.floor(t * 12);
  const h = hash2(slot, seed);
  if (h < 0.05) return 0.15;
  if (h < 0.1) return 0.55;
  return 0.88 + 0.12 * Math.sin(t * 31 + seed);
}

export const FONT = '"Bahnschrift", "Arial Narrow", "Roboto Condensed", "Segoe UI", sans-serif';

// Мягкое свечение без shadowBlur (он дорогой на GPU-холсте): кэшированный радиальный спрайт.
const glowCache = new Map();
function glowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, rgba(color, 1));
  rg.addColorStop(0.25, rgba(color, 0.45));
  rg.addColorStop(1, rgba(color, 0));
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  glowCache.set(color, c);
  return c;
}
export function drawGlow(ctx, x, y, r, color, alpha = 1) {
  const op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = ga * alpha;
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = ga;
}

// Спрайт из функции рисования в локальных координатах: bounds = [x0, y0, x1, y1] в единицах, k = px на единицу
export function bakeSprite(bounds, k, paint) {
  const [x0, y0, x1, y1] = bounds;
  const c = makeCanvas(Math.ceil((x1 - x0) * k), Math.ceil((y1 - y0) * k));
  const g = c.getContext('2d');
  g.scale(k, k);
  g.translate(-x0, -y0);
  paint(g);
  return { c, x0, y0, w: x1 - x0, h: y1 - y0 };
}
export function drawSprite(ctx, sp) { ctx.drawImage(sp.c, sp.x0, sp.y0, sp.w, sp.h); }
