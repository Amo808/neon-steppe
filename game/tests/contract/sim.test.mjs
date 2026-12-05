// Контракт. Исполнитель и агенты конвейера этот файл не правят.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step, summarize } from '../../src/sim.js';
import { UPGRADES, newSave, applyRun, buyUpgrade } from '../../src/meta.js';
import { FINISH_X } from '../../src/config.js';
import { drive } from './autopilot.mjs';

test('начальное состояние заезда', () => {
  const s = createRun({ upgrades: {} });
  assert.equal(s.status, 'running');
  assert.equal(s.fuel, s.fuelMax);
  assert.ok(s.fuelMax > 0);
  assert.equal(s.distance, 0);
  for (const k of ['x', 'y', 'vx', 'vy', 'pitch', 'fuel', 'time']) assert.equal(typeof s[k], 'number', k);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(s)));
});

test('симуляция детерминирована', () => {
  const a = drive({}, 20);
  const b = drive({}, 20);
  assert.deepEqual(a, b);
});

test('топливо тратится только на газу', () => {
  const idle = createRun({ upgrades: {} });
  for (let i = 0; i < 120; i++) step(idle, { gas: false, brake: false });
  assert.equal(idle.fuel, idle.fuelMax);
  const gas = createRun({ upgrades: {} });
  for (let i = 0; i < 120; i++) step(gas, { gas: true, brake: false });
  assert.ok(gas.fuel < gas.fuelMax);
  assert.ok(gas.x > idle.x, 'на газу машина уехала дальше');
});

test('без улучшений: топливо кончается до финиша, награды хватает на первое улучшение', () => {
  const s = drive({});
  assert.equal(s.status, 'out_of_fuel');
  assert.ok(s.distance < FINISH_X);
  const sum = summarize(s);
  assert.equal(sum.finished, false);
  assert.equal(sum.reason, 'out_of_fuel');
  assert.equal(sum.reward, Math.floor(sum.distance) + sum.coins * 5 + sum.cargoBonus);
  assert.ok(sum.cargoBonus >= 0);
  assert.ok(sum.cargoTotal > 0 && sum.cargoKept >= 0 && sum.cargoKept <= sum.cargoTotal);
  assert.ok(sum.reward >= UPGRADES.engine.costs[0], `награда ${sum.reward}`);
});

test('бак первого уровня: едет дальше', () => {
  const base = drive({});
  const tank = drive({ tank: 1 });
  assert.ok(tank.fuelMax > base.fuelMax);
  assert.ok(tank.distance > base.distance, `${tank.distance} > ${base.distance}`);
});

test('все улучшения на максимум: финиш и бонус', () => {
  const s = drive({ engine: 3, tank: 3, wheels: 3, straps: 3 }, 240);
  assert.equal(s.status, 'finished', `дистанция ${s.distance}, время ${s.time}`);
  const sum = summarize(s);
  assert.equal(sum.finished, true);
  assert.equal(sum.reward, Math.floor(sum.distance) + sum.coins * 5 + sum.cargoBonus + 500);
});

test('meta: награда и покупка улучшения', () => {
  const save0 = newSave();
  assert.deepEqual(save0, { money: 0, upgrades: { engine: 0, tank: 0, wheels: 0, straps: 0 }, runs: 0, best: 0 });
  for (const id of ['engine', 'tank', 'wheels', 'straps']) {
    assert.equal(UPGRADES[id].maxLevel, 3);
    assert.equal(UPGRADES[id].costs.length, 3);
    assert.equal(typeof UPGRADES[id].name, 'string');
  }

  assert.deepEqual(buyUpgrade(save0, 'engine'), { ok: false, error: 'not_enough_money' });
  assert.deepEqual(buyUpgrade(save0, 'wings'), { ok: false, error: 'unknown_upgrade' });

  const save1 = applyRun(save0, { distance: 320.7, coins: 0, finished: false, reason: 'out_of_fuel', reward: 320 });
  assert.equal(save0.money, 0, 'исходное сохранение не меняется');
  assert.equal(save1.money, 320);
  assert.equal(save1.runs, 1);
  assert.equal(save1.best, 320.7);

  const bought = buyUpgrade(save1, 'engine');
  assert.equal(bought.ok, true);
  assert.equal(bought.save.upgrades.engine, 1);
  assert.equal(bought.save.money, 320 - UPGRADES.engine.costs[0]);
  assert.equal(save1.upgrades.engine, 0, 'исходное сохранение не меняется');

  const maxed = { ...save1, money: 99999, upgrades: { engine: 3, tank: 0, wheels: 0 } };
  assert.deepEqual(buyUpgrade(maxed, 'engine'), { ok: false, error: 'max_level' });
});
