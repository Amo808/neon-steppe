import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step, summarize } from '../src/sim.js';
import { ITEMS, buildItems, heightAt, GAPS, OBSTACLES } from '../src/track.js';
import * as C from '../src/config.js';
import { drive } from './contract/autopilot.mjs';

const BRAKE = { gas: false, brake: true };
const taken = (s) => ITEMS.reduce((n, _, i) => n + (s[`i${i}taken`] ? 1 : 0), 0);

// Копия состояния, перенесённая так, что центр корпуса стоит над точкой x (мир соберётся заново по полям)
function teleport(s, x, patch = {}) {
  const c = JSON.parse(JSON.stringify(s));
  const dx = x - c.x;
  const dy = heightAt(x) - heightAt(c.x);
  const keys = [['x', 'y'], ['w1x', 'w1y'], ['w2x', 'w2y'], ...C.CARGO.map((_, i) => [`c${i}x`, `c${i}y`])];
  for (const [kx, ky] of keys) { c[kx] += dx; c[ky] += dy; }
  c.vx = 0; c.vy = 0; c.av = 0; c.w1w = 0; c.w2w = 0;
  return Object.assign(c, patch);
}

const firstOf = (kind) => ITEMS.findIndex((it) => it.kind === kind);

test('расстановка: монеты и канистры на трассе, вне расщелин и трамплинов, по возрастанию x', () => {
  const coins = ITEMS.filter((it) => it.kind === 'coin');
  const cans = ITEMS.filter((it) => it.kind === 'canister');
  assert.ok(coins.length >= 30, `монет ${coins.length}`);
  assert.equal(cans.length, C.CANISTER_COUNT);
  for (let i = 0; i < ITEMS.length; i++) {
    const it = ITEMS[i];
    assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y));
    assert.ok(it.x > C.START_X + 50 && it.x < C.FINISH_X);
    assert.ok(it.y > heightAt(it.x));
    if (i) assert.ok(it.x >= ITEMS[i - 1].x);
    for (const g of GAPS) assert.ok(it.x < g.x0 || it.x > g.x1, `предмет в расщелине x=${it.x}`);
    for (const r of C.RAMPS) assert.ok(it.x < r.x || it.x > r.x + r.len + r.drop, `предмет на трамплине x=${it.x}`);
    for (const ob of OBSTACLES) assert.ok(Math.abs(it.x - ob.x) > ob.w / 2 + 1, `предмет на препятствии x=${it.x}`);
  }
});

test('расстановка детерминирована и не зовёт Math.random', () => {
  const orig = Math.random;
  Math.random = () => { throw new Error('Math.random запрещён'); };
  try {
    const a = buildItems();
    const b = buildItems();
    assert.deepEqual(a, b);
    assert.deepEqual(a, ITEMS);
  } finally {
    Math.random = orig;
  }
});

test('на старте ничего не подобрано, флаги i<n>taken плоские', () => {
  const s = createRun({ upgrades: {} });
  step(s, BRAKE);
  assert.equal(s.coins, 0);
  assert.equal(s.canisters, 0);
  ITEMS.forEach((_, i) => assert.equal(s[`i${i}taken`], 0));
});

test('подбор монеты: coins += 1, повторно не берётся', () => {
  const i = firstOf('coin');
  const s = teleport(createRun({ upgrades: {} }), ITEMS[i].x);
  step(s, BRAKE);
  assert.equal(s[`i${i}taken`], 1);
  assert.ok(s.coins >= 1);
  assert.equal(s.coins, taken(s), 'монет столько же, сколько поднятых флагов монет');
  const before = s.coins;
  for (let k = 0; k < 30; k++) step(s, BRAKE);
  assert.equal(s.coins, before, 'стоя на месте, монету второй раз не взять');
});

test('подобранное переживает JSON-копию и не берётся снова', () => {
  const i = firstOf('coin');
  const s = teleport(createRun({ upgrades: {} }), ITEMS[i].x);
  step(s, BRAKE);
  const coins = s.coins;
  const copy = JSON.parse(JSON.stringify(s));
  assert.equal(copy[`i${i}taken`], 1);
  // вернули машину на ту же монету уже из копии
  const back = teleport(copy, ITEMS[i].x);
  for (let k = 0; k < 30; k++) step(back, BRAKE);
  assert.equal(back.coins, coins);
  assert.equal(back.coins, taken(back));

  const j = firstOf('canister');
  const t = teleport(createRun({ upgrades: {} }), ITEMS[j].x, { fuel: 10 });
  step(t, BRAKE);
  const again = teleport(JSON.parse(JSON.stringify(t)), ITEMS[j].x);
  const fuel = again.fuel;
  for (let k = 0; k < 30; k++) step(again, BRAKE);
  assert.equal(again.canisters, 1);
  assert.equal(again.fuel, fuel, 'канистра из копии второй раз не заправляет');
});

test('канистра: +20% бака, но не выше fuelMax', () => {
  const j = firstOf('canister');
  for (const tank of [0, 2]) {
    const base = createRun({ upgrades: { tank } });
    const a = teleport(base, ITEMS[j].x, { fuel: 10 });
    step(a, BRAKE);
    assert.equal(a.canisters, 1);
    assert.ok(Math.abs(a.fuel - (10 + C.CANISTER_FUEL_SHARE * a.fuelMax)) < 1e-9, `tank ${tank}: ${a.fuel}`);
    const b = teleport(base, ITEMS[j].x, { fuel: base.fuelMax - 5 });
    step(b, BRAKE);
    assert.equal(b.fuel, b.fuelMax);
  }
});

test('предмет дальше радиуса подбора не берётся', () => {
  const i = firstOf('coin');
  // слева от первой монеты: до неё 1.2 + полкорпуса с колесом + запас
  const s = teleport(createRun({ upgrades: {} }), ITEMS[i].x - 4);
  step(s, BRAKE);
  assert.equal(s[`i${i}taken`], 0);
});

test('summarize: каждая монета +COIN_VALUE к награде', () => {
  const s = createRun({ upgrades: {} });
  for (let k = 0; k < 120; k++) step(s, { gas: true, brake: false });
  const r0 = summarize({ ...s, coins: 0 }).reward;
  const r7 = summarize({ ...s, coins: 7 }).reward;
  assert.equal(C.COIN_VALUE, 5);
  assert.equal(r7 - r0, 35);
  assert.equal(summarize({ ...s, coins: 7 }).coins, 7);
});

test('баланс с предметами: L0 без топлива до финиша, L3 автопилот финиширует', () => {
  const l0 = drive({});
  const full = { engine: 3, tank: 3, wheels: 3, straps: 3 };
  const l3 = drive(full);
  console.log(`# L0: ${l0.status} ${l0.distance.toFixed(1)} м, монет ${l0.coins}, канистр ${l0.canisters}, награда ${summarize(l0).reward}`);
  console.log(`# L3: ${l3.status} ${l3.distance.toFixed(1)} м, монет ${l3.coins}, канистр ${l3.canisters}, награда ${summarize(l3).reward}`);
  assert.equal(l0.status, 'out_of_fuel');
  assert.equal(l3.status, 'finished');
  assert.ok(l3.coins > 0);
  assert.ok(l0.coins > 0 && l0.canisters >= 1, 'канистры лежат там, где машина едет по земле');
});

// ---------------------------------------------------------------- отрисовка на заглушке canvas

function stubCtx(calls) {
  const base = {
    globalAlpha: 1, lineWidth: 1, font: '', canvas: { width: 1, height: 1 },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: (t) => ({ width: String(t).length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
  };
  return new Proxy(base, {
    get(t, p) {
      if (p in t) return t[p];
      return (...args) => { calls.push([p, args]); };
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}

async function makeRenderer() {
  const calls = [];
  globalThis.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720 };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return stubCtx(calls); }
  };
  const { createRenderer } = await import('../src/render.js');
  const canvas = { style: {}, width: 0, height: 0, getContext: () => stubCtx(calls) };
  return { r: createRenderer(canvas), calls };
}

test('HUD рисуется при coins=0 и при подборе монеты и канистры, state не меняется', async () => {
  const { r, calls } = await makeRenderer();
  const s = createRun({ upgrades: {} });
  step(s, BRAKE);
  assert.equal(s.coins, 0);
  const save = { money: 0, best: 0 };
  const snap = JSON.stringify(s);
  r.draw({ state: s, input: {}, save, screen: 'run', time: 1 });
  assert.equal(JSON.stringify(s), snap, 'render только читает state');
  const texts = () => calls.filter(([p]) => p === 'fillText').map(([, a]) => String(a[0]));
  assert.ok(texts().includes('0'), 'счётчик монет показывает 0');

  // подбор: coins и canisters выросли между кадрами -> «+1» и «+20%»
  calls.length = 0;
  s.coins = 1; s.canisters = 1;
  r.draw({ state: s, input: {}, save, screen: 'run', time: 1.1 });
  assert.ok(texts().includes('1'));
  assert.ok(texts().includes('+1'), 'вспышка +1 у счётчика монет');
  assert.ok(texts().includes('+20%'), 'янтарная вспышка у полосы топлива');

  // через секунду вспышки гаснут
  calls.length = 0;
  r.draw({ state: s, input: {}, save, screen: 'run', time: 2.5 });
  assert.ok(!texts().includes('+1') && !texts().includes('+20%'));
});

test('предметы рисуются, подобранный исчезает', async () => {
  const { r, calls } = await makeRenderer();
  const art = await import('../src/art/index.js');
  assert.equal(typeof art.drawCoin, 'function');
  assert.equal(typeof art.drawFuelCan, 'function');
  const i = firstOf('coin');
  const s = teleport(createRun({ upgrades: {} }), ITEMS[i].x - 6);
  step(s, BRAKE);
  const arcs = () => calls.filter(([p]) => p === 'arc').length;
  calls.length = 0;
  r.draw({ state: s, input: {}, save: {}, screen: 'run', time: 1 });
  const withCoins = arcs();
  // те же кадры, но все монеты на экране помечены подобранными
  const t = JSON.parse(JSON.stringify(s));
  ITEMS.forEach((_, k) => { t[`i${k}taken`] = 1; });
  calls.length = 0;
  r.draw({ state: t, input: {}, save: {}, screen: 'run', time: 1 });
  assert.ok(arcs() < withCoins, `дуг ${arcs()} при подобранных против ${withCoins}`);
});
