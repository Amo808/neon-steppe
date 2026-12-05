// Механика глазами ботов: пять политик × уровни 0 и 3, инварианты физики на каждом шаге.
// Таблица тех же прогонов: node tests/playtest-trace.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step } from '../src/sim.js';
import { RAMPS } from '../src/config.js';
import { POLICIES, novice, careful } from './policies.mjs';
import { trace } from './playtest-trace.mjs';

const LEVELS = [0, 3];
const up = (L, straps = L) => ({ engine: L, tank: L, wheels: L, straps });
const runs = {};
for (const L of LEVELS) for (const [name, make] of Object.entries(POLICIES)) runs[`${L}:${name}`] = trace(up(L), make());

for (const L of LEVELS) {
  for (const name of Object.keys(POLICIES)) {
    test(`инварианты: ${name}, уровень ${L}`, () => {
      const r = runs[`${L}:${name}`];
      assert.deepEqual(r.bad, [], 'NaN или Infinity в state');
      assert.ok(r.minGap > -0.05, `колесо ниже рельефа на ${(-r.minGap * 100).toFixed(1)} см`);
      assert.equal(r.crateBad, 0, 'колесо или корпус внутри ящика');
      assert.ok(r.s.cargoKept >= 0 && r.s.cargoKept <= r.s.cargoTotal);
    });
  }
}

test('на ровном без газа машина стоит: < 0.1 м/с за 4 с и без дрожи', () => {
  const s = createRun({ upgrades: {} });
  const x0 = s.x;
  let maxSpeed = 0, maxSpin = 0;
  for (let i = 0; i < 600; i++) {
    step(s, { gas: false, brake: false });
    if (s.time >= 4) { maxSpeed = Math.max(maxSpeed, s.speed); maxSpin = Math.max(maxSpin, Math.abs(s.av)); }
  }
  assert.ok(maxSpeed < 0.1, `скорость ${maxSpeed}`);
  assert.ok(maxSpin < 0.05, `качка ${maxSpin} рад/с`);
  assert.ok(Math.abs(s.x - x0) < 0.2, 'машина не уползла');
  assert.equal(s.cargoKept, s.cargoTotal, 'груз лежит на месте');
});

test('тормоз останавливает разогнанную машину на ровном за 4 с', () => {
  const s = createRun({ upgrades: {} });
  for (let i = 0; i < 60; i++) step(s, { gas: true, brake: false });
  assert.ok(s.speed > 4, `разгон за 1 с: ${s.speed}`);
  for (let i = 0; i < 240; i++) step(s, { gas: false, brake: true });
  assert.ok(s.speed < 0.1, `скорость ${s.speed}`);
});

test('новичок с газом в пол на L0 перелетает первый трамплин и не разбивается на нём', () => {
  const r = runs['0:новичок (газ в пол)'];
  const r1 = RAMPS[0];
  assert.ok(r.s.distance > r1.x + r1.len + 30, `дистанция ${r.s.distance}`);
  assert.notEqual(r.s.status, 'running');
  assert.ok(r.s.jumps >= 1, 'хоть один прыжок');
  assert.ok(r.s.cargoKept < r.s.cargoTotal, 'но часть груза теряет');
});

test('аккуратная езда довозит груза не меньше, чем газ в пол', () => {
  for (const L of LEVELS) {
    const a = runs[`${L}:газ с паузами`].s.cargoKept;
    const n = runs[`${L}:новичок (газ в пол)`].s.cargoKept;
    assert.ok(a >= n, `L${L}: аккуратно ${a}, новичок ${n}`);
  }
});

test('крепления 3 теряют меньше груза, чем крепления 0 (сумма по ботам и уровням)', () => {
  const kept = (straps) => {
    let sum = 0;
    for (const L of LEVELS) for (const pol of [() => novice, () => careful()]) {
      const s = createRun({ upgrades: up(L, straps) });
      const p = pol();
      for (let i = 0; i < 300 * 60 && s.status === 'running'; i++) step(s, p(s));
      sum += s.cargoKept;
    }
    return sum;
  };
  const k0 = kept(0), k3 = kept(3);
  assert.ok(k3 > k0, `straps 3: ${k3}, straps 0: ${k0}`);
});

test('скорости в коридорах: L0 50-85 км/ч, L3 110-160 км/ч', () => {
  for (const name of ['новичок (газ в пол)', 'автопилот контракта']) {
    const v0 = runs[`0:${name}`].vmax * 3.6, v3 = runs[`3:${name}`].vmax * 3.6;
    assert.ok(v0 > 50 && v0 < 85, `${name} L0: ${v0}`);
    assert.ok(v3 > 110 && v3 < 160, `${name} L3: ${v3}`);
  }
  // крейсерская новичка на L0: средняя скорость 45-70 км/ч
  const r = runs['0:новичок (газ в пол)'].s;
  const avg = (r.distance / r.time) * 3.6;
  assert.ok(avg > 45 && avg < 70, `средняя ${avg}`);
});

test('на L3 трамплин даёт настоящий полёт (> 1 с в воздухе)', () => {
  assert.ok(runs['3:автопилот контракта'].s.maxAir > 1);
  assert.ok(runs['0:автопилот контракта'].s.maxAir > 0.6);
});
