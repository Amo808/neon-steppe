// Рельеф трассы, трамплины, расщелины, препятствия. Чистые функции, без DOM.
import {
  SEED, FINISH_X, START_X, TRACK_FLAT_START, TRACK_WAVES, TRACK_AMP_GROWTH,
  RAMPS, GAP_DEFS, OBSTACLE_COUNT, OBSTACLE_MIN_GAP, OBSTACLE_KINDS,
  ITEMS_SEED, COIN_GROUP_SPAN, COIN_GROUP_MIN, COIN_GROUP_MAX, COIN_SPACING, COIN_HEIGHT,
  CANISTER_COUNT, CANISTER_HEIGHT, ITEM_CLEARANCE, CANISTER_AFTER_RAMP,
} from './config.js';
import * as C from './config.js';

// Генератор с зерном (mulberry32)
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth01(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

// Синусоиды с ростом амплитуды к концу, с плавным входом после старта
function waves(x) {
  const fade = smooth01((x - START_X) / TRACK_FLAT_START);
  const grow = 1 + TRACK_AMP_GROWTH * Math.min(1, Math.max(0, x / FINISH_X));
  let h = 0;
  for (const w of TRACK_WAVES) h += w.amp * (Math.sin(w.freq * x + w.phase) - Math.sin(w.phase));
  return h * grow * fade;
}

function rampAt(x) {
  for (const r of RAMPS) {
    if (x < r.x || x > r.x + r.len + r.drop) continue;
    if (x <= r.x + r.len) {
      const t = (x - r.x) / r.len;
      return r.h * t * t;
    }
    const t = (x - r.x - r.len) / r.drop;
    return r.h * (1 - smooth01(t));
  }
  return 0;
}

function gapAt(x) {
  for (const g of GAP_DEFS) {
    if (x <= g.x0 || x >= g.x1) continue;
    const t = (x - g.x0) / (g.x1 - g.x0);
    return -g.depth * 0.5 * (1 - Math.cos(2 * Math.PI * t));
  }
  return 0;
}

// Высота без провалов: по ней считаются края расщелин
export function baseHeightAt(x) {
  return waves(x) + rampAt(x);
}

export function heightAt(x) {
  return baseHeightAt(x) + gapAt(x);
}

const SLOPE_H = 0.05;
export function slopeAt(x) {
  return (heightAt(x + SLOPE_H) - heightAt(x - SLOPE_H)) / (2 * SLOPE_H);
}

export const GAPS = GAP_DEFS.map((g) => ({ x0: g.x0, x1: g.x1 }));

export function gapIndexAt(x) {
  for (let i = 0; i < GAP_DEFS.length; i++) if (x > GAP_DEFS[i].x0 && x < GAP_DEFS[i].x1) return i;
  return -1;
}

function isFree(x, margin) {
  for (const r of RAMPS) if (x > r.x - margin && x < r.x + r.len + r.drop + margin) return false;
  for (const g of GAP_DEFS) if (x > g.x0 - margin && x < g.x1 + margin) return false;
  return x > START_X + 60 && x < FINISH_X - 20;
}

function buildObstacles() {
  const rng = makeRng(SEED);
  const list = [];
  const span = (FINISH_X - 100) / OBSTACLE_COUNT;
  for (let i = 0; i < OBSTACLE_COUNT; i++) {
    let x = 80 + i * span + rng() * (span - 10);
    let tries = 0;
    while (!isFree(x, 12) && tries < 40) { x += 3; tries++; }
    if (!isFree(x, 12)) continue;
    if (list.length && x - list[list.length - 1].x < OBSTACLE_MIN_GAP) continue;
    const kind = OBSTACLE_KINDS[Math.floor(rng() * OBSTACLE_KINDS.length)];
    // ящик: подвижное тело, его можно сбить; остов: низкий неподвижный бугор, через него переезжают
    const w = kind === 'crate' ? 0.7 : 2.4;
    const h = kind === 'crate' ? 0.7 : 0.45;
    list.push({ x: Math.round(x * 10) / 10, w, h, kind });
  }
  return list;
}

export const OBSTACLES = buildObstacles();

// Предметы: монеты группами и канистры. Свободное место = не у трамплинов, расщелин и препятствий.
function itemFree(x) {
  if (!isFree(x, ITEM_CLEARANCE)) return false;
  for (const ob of OBSTACLES) if (Math.abs(x - ob.x) < ITEM_CLEARANCE + ob.w / 2) return false;
  return true;
}

// Канистра лежит на земле: не в зоне полёта после трамплина
function canisterFree(x) {
  if (!itemFree(x)) return false;
  for (const r of RAMPS) {
    const end = r.x + r.len + r.drop;
    if (x > end && x < end + CANISTER_AFTER_RAMP) return false;
  }
  return true;
}

// Ищет свободную точку от x вперёд, не дальше limit; null, если не нашлось
function findFree(x, limit, free = itemFree) {
  for (let p = x; p <= limit; p += 1) if (free(p)) return p;
  return null;
}

export function buildItems() {
  const rng = makeRng(ITEMS_SEED);
  const items = [];
  const round = (v) => Math.round(v * 10) / 10;
  for (let seg = START_X + 60; seg + COIN_GROUP_SPAN <= FINISH_X; seg += COIN_GROUP_SPAN) {
    const n = COIN_GROUP_MIN + Math.floor(rng() * (COIN_GROUP_MAX - COIN_GROUP_MIN + 1));
    const len = (n - 1) * COIN_SPACING;
    const x0 = findFree(seg + rng() * (COIN_GROUP_SPAN - len - 10), seg + COIN_GROUP_SPAN - len);
    if (x0 == null) continue;
    for (let k = 0; k < n; k++) {
      const x = round(x0 + k * COIN_SPACING);
      if (!itemFree(x)) continue;
      items.push({ kind: 'coin', x, y: heightAt(x) + COIN_HEIGHT });
    }
  }
  const span = (FINISH_X - START_X - 100) / CANISTER_COUNT;
  for (let i = 0; i < CANISTER_COUNT; i++) {
    const a = START_X + 100 + i * span;
    // свободно и не поверх монеты
    const free = (p) => canisterFree(p) && !items.some((it) => Math.abs(it.x - round(p)) < 2);
    const x0 = findFree(a + span * (0.3 + 0.4 * rng()), a + span, free);
    if (x0 == null) continue;
    const x = round(x0);
    items.push({ kind: 'canister', x, y: heightAt(x) + CANISTER_HEIGHT });
  }
  items.sort((p, q) => p.x - q.x);
  return items;
}

export const ITEMS = buildItems();

// Вершины рельефа для цепочки planck: шаг step, от x0 до x1
export function terrainVertices(x0, x1, step) {
  const pts = [];
  const n = Math.ceil((x1 - x0) / step);
  for (let i = 0; i <= n; i++) {
    const x = x0 + i * step;
    pts.push({ x, y: heightAt(x) });
  }
  return pts;
}

// Точки зацепа для аркана: дроны над ямами и верхушки опор ЛЭП. y: абсолютная высота точки.
export const ANCHORS = [
  ...GAP_DEFS.map((g) => {
    const x = (g.x0 + g.x1) / 2;
    return { x, y: baseHeightAt(x) + C.ANCHOR_DRONE_H, kind: 'drone' };
  }),
  ...C.ANCHOR_PYLONS.map((x) => ({ x, y: baseHeightAt(x) + C.ANCHOR_PYLON_H, kind: 'pylon' })),
].sort((a, b) => a.x - b.x);

// Ближайшая точка, за которую можно зацепиться из (x, y); -1, если нет.
export function anchorInReach(x, y) {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < ANCHORS.length; i++) {
    const a = ANCHORS[i];
    if (a.x < x - C.ARKAN_BEHIND || a.y < y + 1) continue;
    const d = Math.hypot(a.x - x, a.y - y);
    if (d <= C.ARKAN_REACH && d < bestD) { best = i; bestD = d; }
  }
  return best;
}

// Беркут i, пока кружит: восьмёрка над точкой C.EAGLES[i]
export function eagleIdlePos(i, t) {
  const x0 = C.EAGLES[i];
  return {
    x: x0 + 5 * Math.sin(t * 0.7 + i * 2),
    y: baseHeightAt(x0) + C.EAGLE_ALT + 1.6 * Math.sin(t * 1.4 + i),
  };
}
