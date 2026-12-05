// Пыльная буря после STORM_X: встречный ветер замедляет машину, но финишу не мешает,
// а до STORM_X заезд идёт ровно как без бури.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, step, windAt } from '../src/sim.js';
import { STORM_X, FINISH_X } from '../src/config.js';
import { autopilot, drive } from './contract/autopilot.mjs';
import { novice } from './policies.mjs';

const FULL = { engine: 3, tank: 3, wheels: 3, straps: 3 };

// Заезд политикой; windScale 0 выключает бурю. Отмечает время входа в бурю и шаги до него.
function run(upgrades, policy, windScale = 1, maxSeconds = 300) {
  const s = createRun({ upgrades });
  s.windScale = windScale;
  const before = [];
  let tIn = null;
  let maxForce = 0;
  for (let i = 0; i < maxSeconds * 60 && s.status === 'running'; i++) {
    step(s, policy(s));
    if (s.x <= STORM_X) before.push([s.x, s.y, s.vx, s.vy, s.pitch, s.fuel, s.windForce]);
    else if (tIn == null) tIn = s.time;
    maxForce = Math.max(maxForce, s.windForce);
  }
  return { s, before, tIn, maxForce };
}

test('буря: ветер только после STORM_X, детерминирован, ограничен', () => {
  for (let x = 0; x <= STORM_X; x += 7.3) assert.equal(windAt(x, x * 0.1), 0, `x=${x}`);
  for (let x = STORM_X + 0.5; x <= FINISH_X; x += 3.1) {
    for (const t of [0, 13.7, 61.2]) {
      const w = windAt(x, t);
      assert.ok(w > 0 && w <= 1, `x=${x} t=${t} w=${w}`);
      assert.equal(w, windAt(x, t));
    }
  }
  // к финишу в среднем сильнее, чем на входе в бурю
  const avg = (x) => { let a = 0; for (let t = 0; t < 30; t += 0.1) a += windAt(x, t); return a / 300; };
  assert.ok(avg(FINISH_X - 5) > avg(STORM_X + 5) * 1.8);
});

test('буря: на участке после STORM_X машина едет медленнее, чем без ветра', () => {
  const on = run(FULL, autopilot, 1);
  const off = run(FULL, autopilot, 0);
  assert.equal(off.s.status, 'finished');
  assert.equal(on.s.status, 'finished');
  const tOn = on.s.time - on.tIn;
  const tOff = off.s.time - off.tIn;
  console.log(`буря: ${tOn.toFixed(2)} с против ${tOff.toFixed(2)} с без ветра, пик силы ${on.maxForce.toFixed(1)} Н`);
  assert.ok(tOn > tOff * 1.03, `в бурю ${tOn.toFixed(2)} с, без ветра ${tOff.toFixed(2)} с`);
  assert.ok(on.maxForce > 0);
  assert.equal(off.maxForce, 0);
  // до бури заезды совпадают бит в бит
  assert.deepEqual(on.before, off.before);
});

test('буря: автопилот с полными улучшениями финиширует, как в контракте', () => {
  const s = drive(FULL, 240);
  assert.equal(s.status, 'finished', `дистанция ${s.distance}, время ${s.time}`);
});

test('буря: новичок без улучшений до STORM_X едет ровно как без бури', () => {
  const on = run({}, novice, 1);
  const off = run({}, novice, 0);
  assert.ok(on.before.length > 0);
  assert.deepEqual(on.before, off.before);
  for (const row of on.before) assert.equal(row[6], 0);
  if (on.s.x <= STORM_X) {
    assert.equal(on.s.status, off.s.status);
    assert.equal(on.s.distance, off.s.distance);
  }
});

test('буря: drawStorm рисует конечными числами и при level 0 ничего не рисует', async () => {
  const { drawStorm } = await import('../src/art/storm.js');
  const mk = () => {
    const log = { calls: 0 };
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (o, k) => {
        if (k in o) return o[k];
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
        return (...a) => {
          log.calls += 1;
          for (const v of a) assert.ok(typeof v !== 'number' || Number.isFinite(v), `${String(k)}(${a})`);
        };
      },
      set: (o, k, v) => { o[k] = v; return true; },
    });
    return { ctx, log };
  };
  const zero = mk();
  drawStorm(zero.ctx, 1024, 600, 3, { level: 0, push: 1, camX: 100 });
  assert.equal(zero.log.calls, 0);
  const weak = mk(), strong = mk();
  drawStorm(weak.ctx, 1024, 600, 12.3, { level: 0.35, push: 0, camX: 51234 });
  drawStorm(strong.ctx, 1024, 600, 12.3, { level: 1, push: 1, camX: 51234 });
  assert.ok(strong.log.calls > weak.log.calls * 1.5, `${strong.log.calls} > ${weak.log.calls}`);
});

test('буря: поля ветра плоские и переживают JSON-копию', () => {
  const s = createRun({ upgrades: {} });
  const c = JSON.parse(JSON.stringify(s));
  assert.equal(c.windForce, 0);
  assert.equal(c.windScale, 1);
  assert.equal(typeof c.wind, 'number');
});
