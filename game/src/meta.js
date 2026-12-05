// Деньги и улучшения. Чистые функции: входной save не меняется.
import { UPGRADE_COSTS } from './config.js';

export const UPGRADES = {
  engine: { name: 'Двигатель', maxLevel: 3, costs: [...UPGRADE_COSTS] },
  tank: { name: 'Бак', maxLevel: 3, costs: [...UPGRADE_COSTS] },
  wheels: { name: 'Колёса', maxLevel: 3, costs: [...UPGRADE_COSTS] },
  straps: { name: 'Крепления', maxLevel: 3, costs: [...UPGRADE_COSTS] },
};

export function newSave() {
  return { money: 0, upgrades: { engine: 0, tank: 0, wheels: 0, straps: 0 }, runs: 0, best: 0 };
}

function clone(save) {
  const base = newSave();
  const src = save || {};
  const out = {
    money: Number.isFinite(src.money) ? src.money : 0,
    upgrades: { ...base.upgrades, ...(src.upgrades || {}) },
    runs: Number.isFinite(src.runs) ? src.runs : 0,
    best: Number.isFinite(src.best) ? src.best : 0,
  };
  // необязательный счётчик подсказок вращения в прыжке: переносим, если есть
  if (Number.isFinite(src.airHints)) out.airHints = src.airHints;
  return out;
}

export function applyRun(save, summary) {
  const next = clone(save);
  next.money += summary.reward || 0;
  next.runs += 1;
  next.best = Math.max(next.best, summary.distance || 0);
  return next;
}

export function buyUpgrade(save, id) {
  const up = Object.prototype.hasOwnProperty.call(UPGRADES, id) ? UPGRADES[id] : null;
  if (!up) return { ok: false, error: 'unknown_upgrade' };
  const cur = clone(save);
  const level = cur.upgrades[id] || 0;
  if (level >= up.maxLevel) return { ok: false, error: 'max_level' };
  const cost = up.costs[level];
  if (cur.money < cost) return { ok: false, error: 'not_enough_money' };
  cur.money -= cost;
  cur.upgrades[id] = level + 1;
  return { ok: true, save: cur };
}
